// Trusted inputs come from the release and the last locally finalized state.
// No activation height, signer set or key is accepted from a remote RPC.
import { ml_dsa65,ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s } from '@noble/post-quantum/slh-dsa.js'
import { concatBytes,hexToBytes,utf8ToBytes } from '@noble/hashes/utils.js'
import { chain,original,keyDigests,verifyEpochBlock } from './epoch-certificate.mjs'

const successor=Object.freeze({
  committee:'ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101',
  roster:'8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'
})
const domain=utf8ToBytes('ARQ_ROSTER_HANDOFF_V1')
function check(ok,msg){if(!ok)throw Error(msg)}
function word(x){
  check(typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x),'bad digest')
  return hexToBytes(x)
}
function u64(n){
  check(Number.isSafeInteger(n)&&n>4,'bad boundary')
  const a=new Uint8Array(8)
  new DataView(a.buffer).setBigUint64(0,BigInt(n),true)
  return a
}

export function handoffMessage(pin,role,seat) {
  check(pin.chain===chain && pin.seats===12 && pin.quorum===8,'unexpected target')
  check((role===0||role===1)&&Number.isInteger(seat)&&seat>=0&&seat<(role?12:4),'invalid role or seat')
  // Both sides sign the same chain, checkpoint and exact voting rules.
  // Distinct roles prevent reusing signatures when old keys are retained.
  return concatBytes(domain,word(chain),u64(pin.first),word(pin.parent),
    word(pin.beforeCommittee),word(pin.beforeRoster),Uint8Array.of(4,3),
    word(pin.committee),word(pin.roster),Uint8Array.of(12,8,role,seat))
}

function checkSet(keys,pin,role,signatures){
  const count=role?12:4, threshold=role?8:3, seen=new Set()
  check(Array.isArray(signatures)&&signatures.length>=threshold&&signatures.length<=count,'invalid quorum')
  for(const {seat,signature} of signatures){
    const msg=handoffMessage(pin,role,seat)
    check(!seen.has(seat),'duplicate seat')
    seen.add(seat)
    check(signature instanceof Uint8Array&&signature.length===3309+4627+29792,'bad signature length')
    const first=seat*2656, old=seat*1953
    const opts={context:domain}
    check(ml_dsa65.verify(signature.subarray(0,3309),msg,keys.legacy.subarray(old+1,old+1953),opts),
      'invalid voting key signature')
    check(ml_dsa87.verify(signature.subarray(3309,7936),msg,keys.category.subarray(first,first+2592),opts),
      'invalid ML-DSA-87 signature')
    check(slh_dsa_shake_256s.verify(signature.subarray(7936),msg,keys.category.subarray(first+2592,first+2656),opts),
      'invalid SLH-DSA signature')
  }
}

// This primitive checks possession and quorum against caller-supplied trusted
// pins. Mainnet callers must additionally verify the finalized boundary below.
export function verifyEndorsements(pin,oldKeys,newKeys,release,accept){
  const a=keyDigests(oldKeys,4), b=keyDigests(newKeys,12)
  check(a.committee===pin.beforeCommittee&&a.roster===pin.beforeRoster&&
        b.committee===pin.committee&&b.roster===pin.roster,'unexpected key set')
  for(const kind of ['category','legacy']){
    check(oldKeys[kind].every((v,i)=>newKeys[kind][i]===v),'original seats moved')
  }
  checkSet(oldKeys,pin,0,release)
  checkSet(newKeys,pin,1,accept)
}

// Verify the two blocks bracketing an approved transition. This has no write
// path and cannot enroll keys, direct a signer or replace validator replay.
export function verifyBoundary({pin,tip,oldKeys,newKeys,release,accept,lastBlock,firstBlock}){
  check(pin.beforeCommittee===original.committee&&pin.beforeRoster===original.roster,'wrong initial epoch')
  check(pin.committee===successor.committee&&pin.roster===successor.roster,'wrong successor')
  check(tip.chain===chain&&tip.height===pin.first-1&&tip.root===pin.parent,'stale boundary')
  const last=verifyEpochBlock(lastBlock,tip.height,oldKeys)
  check(last.root===pin.parent,'parent not certified')
  verifyEndorsements(pin,oldKeys,newKeys,release,accept)
  return verifyEpochBlock(firstBlock,pin.first,newKeys,pin)
}
