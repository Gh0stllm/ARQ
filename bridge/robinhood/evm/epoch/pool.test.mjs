// In-memory route and accounting tests. The separate settlement script exercises
// the eight-signature verifier with real cryptography.
import {ethers as e} from 'ethers'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import ganache from 'ganache'
import solc from 'solc'
import assert from 'node:assert/strict'
import test from 'node:test'

const require=createRequire(import.meta.url)
const read=f=>readFileSync(f.startsWith('@')?require.resolve(f):new URL('../../'+f,import.meta.url),'utf8')
const source='Gh0stSharedReserve.sol',fixtures='test/FastReserveCases.sol'
const settings={viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
  outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',settings,
 sources:{[source]:{content:read(source)},[fixtures]:{content:read(fixtures)}}}),
 {import:f=>({contents:read(f)})}))
assert.deepEqual((result.errors||[]).filter(e=>e.severity==='error'),[])

test('three relayers, concurrent routes, one balance and one payment per burn',async()=>{
  const dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true}})
  try{
    const provider=new e.BrowserProvider(dev,undefined,{cacheTimeout:-1})
    provider.pollingInterval=15
    const [treasury,one,two,three,customer,other]=await Promise.all([0,1,2,3,4,5].map(i=>provider.getSigner(i)))
    const relays=[one,two,three]
    const ops=relays.map(()=>e.Wallet.createRandom())
    const names=result.contracts[source]
    const mocks=result.contracts[fixtures]
    async function deploy(artifact,...args){
      const f=new e.ContractFactory(artifact.abi,artifact.evm.bytecode.object,treasury)
      return (await f.deploy(...args)).waitForDeployment()
    }
    const sent=async tx=>assert.equal((await (await tx).wait()).status,1)
    const t='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
    await dev.request({method:'evm_setAccountCode',params:[t,'0x'+mocks.ReserveTestToken.evm.deployedBytecode.object]})
    const token=new e.Contract(t,mocks.ReserveTestToken.abi,treasury)
    const pool=await deploy(names.Gh0stSharedReserve,treasury.address,ops.map(k=>k.address))
    const fixture=await deploy(mocks.ReserveFixtureVerifier)
    const unit=10n**18n,units=1000000000n
    await sent(token.mint(treasury.address,20n*unit))
    await sent(token.approve(pool.target,2n*unit))
    await sent(pool.fund(2n*unit))
    const boxes=[]
    for(let i=0;i<2;i++){
      const box=await deploy(names.Gh0stPooledLockbox,fixture.target,pool.target)
      await sent(pool.configure(box.target,2n*unit))
      await sent(token.approve(box.target,4n*unit))
      await sent(box.deposit(4n*unit,e.id('recipient')))
      boxes.push(box)
    }
    const [a,b]=boxes
    async function order(box,label,i=0,deadline=4102444800){
      const burnId=e.id(label),recipient=customer.address
      const types={Advance:['address box','bytes32 burnId','address recipient','uint128 units',
        'uint64 deadline','uint64 epoch'].map(s=>{const [type,name]=s.split(' ');return {name,type}})}
      const epoch=(await pool.routes(box.target)).epoch
      const domain={name:'GH0ST reserve',version:'1',chainId:4663,verifyingContract:pool.target}
      const data={box:box.target,burnId,recipient,units,deadline,epoch}
      const sign=k=>k.signTypedData(domain,types,data)
      return [box.target,burnId,recipient,units,deadline,await sign(ops[i]),await sign(ops[(i+1)%3])]
    }
    async function settle(box,label,recipient=customer.address){
      const proof=e.AbiCoder.defaultAbiCoder().encode(['bytes32','address','uint128'],[e.id(label),recipient,units])
      await sent(fixture.authorize(proof,box.target))
      await sent(box.release(proof))
      await assert.rejects(box.release.staticCall(proof))
    }
    const stale=await order(a,'old')
    await sent(pool.configure(a.target,unit))
    await assert.rejects(pool.advance.staticCall(...stale))
    await assert.rejects(pool.advance.staticCall(...await order(a,'expired',0,1)))
    await assert.rejects(pool.connect(one).withdrawLiquidity.staticCall(unit))
    await sent(pool.connect(one).advance(...await order(a,'first')))
    await assert.rejects(pool.advance.staticCall(...await order(b,'first',1)))
    await assert.rejects(pool.advance.staticCall(...await order(a,'over limit')))
    await sent(pool.connect(two).advance(...await order(b,'second',1)))
    assert.equal(await pool.available(),0n)
    assert.equal(await pool.outstanding(),2n*unit)
    await assert.rejects(pool.advance.staticCall(...await order(b,'third',2)))
    await settle(b,'second')
    await sent(pool.connect(three).advance(...await order(b,'third',2)))
    await settle(a,'first')
    await settle(b,'third')
    assert.equal(await token.balanceOf(customer.address),3n*unit)
    assert.equal(await pool.available(),2n*unit)
    assert.equal(await pool.outstanding(),0n)
    await assert.rejects(pool.advance.staticCall(...await order(b,'first')))
    await settle(a,'direct')
    await assert.rejects(pool.advance.staticCall(...await order(a,'direct')))
    await sent(pool.advance(...await order(a,'mismatch')))
    await settle(a,'mismatch',other.address)
    assert.equal(await token.balanceOf(other.address),unit)
    assert.equal(await pool.outstanding(),0n)
    assert.equal(await pool.available(),unit)
    assert.equal(await token.balanceOf(pool.target),unit)
    for(const box of boxes)assert.equal(await token.balanceOf(box.target),await box.reserve())
  }finally{await dev.disconnect()}
})
