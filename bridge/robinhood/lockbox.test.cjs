const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const solc = require('solc');
const ganache = require('ganache');
const {BrowserProvider,Contract,ContractFactory,ZeroAddress,id,concat,encodeRlp,keccak256,toBeHex} = require('ethers');

const tokenAddress='0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
const arqChain='0x72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f';
const arqRecipient='0x609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73';
const historicalSender='0x8bb412eae50f7ff431c2779909cdbb531fd2791d';
const historicalAlias='0x9cc512eae50f7ff431c2779909cdbb531fd28a2e';
const fixture=`pragma solidity 0.8.30;
import "./Gh0stLockbox.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
contract TestToken is ERC20 {
    constructor() ERC20("Fixture","TEST") {}
    function give(address owner,uint256 amount) external { _mint(owner,amount); }
}
contract TestWallet {
    address immutable owner = msg.sender;
    function lock(Gh0stLockbox box, uint256 amount, bytes32 receiver) external {
        require(msg.sender == owner);
        box.TOKEN().approve(address(box),amount);
        box.deposit(amount,receiver);
    }
}
// Recognizes one fixed case only. No mainnet finality is implemented here.
contract Fixture is IArqBurnVerifier {
    address immutable recipient; uint128 immutable units;
    constructor(address to,uint128 n){recipient=to;units=n;}
    function verify(bytes calldata proof,bytes32 chain,uint256 rh,address box,address token)
      external view returns(bytes32,address,uint128) {
        require(chain==${arqChain} && rh==4663 && box==msg.sender && token==${tokenAddress});
        if(keccak256(proof)==keccak256(hex"03")) return(keccak256("misdirected fixture"), address(0x1234), units);
        require(keccak256(proof)==keccak256(hex"01")); return(keccak256("test burn"),recipient,units);
    }
}`;
function compile() {
    const contents=fs.readFileSync(path.join(__dirname,'Gh0stLockbox.sol'),'utf8');
    const input={language:'Solidity',sources:{'Gh0stLockbox.sol':{content:contents},'Fixture.sol':{content:fixture}},
        settings:{optimizer:{enabled:true,runs:200},evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}};
    const out=JSON.parse(solc.compile(JSON.stringify(input),{import:name=>({contents:fs.readFileSync(require.resolve(name),'utf8')})}));
    assert.deepEqual((out.errors||[]).filter(e=>e.severity==='error'),[]);
    return out.contracts;
}
test('local escrow preserves explicit cross-chain recipients, precision and reserves',async()=>{
    const c=compile(), dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true}});
    try {
        const p=new BrowserProvider(dev); p.pollingInterval=30;
        const sender=await p.getSigner(), who=await sender.getAddress();
        const amount=1000000n*10n**18n, scale=10n**9n;
        // Illustrative retained native fee. No ARQ fee payment is claimed by this test.
        const units=amount/scale-5773n;
        async function deploy(file,name,...args) {
            const a=c[file][name]; return (await new ContractFactory(a.abi,a.evm.bytecode.object,sender).deploy(...args)).waitForDeployment();
        }
        const tokenArtifact=c['Fixture.sol'].TestToken;
        await dev.request({method:'evm_setAccountCode',params:[tokenAddress,'0x'+tokenArtifact.evm.deployedBytecode.object]});
        const token=new Contract(tokenAddress,tokenArtifact.abi,sender);
        const verifier=await deploy('Fixture.sol','Fixture',historicalSender,units);
        const box=await deploy('Gh0stLockbox.sol','Gh0stLockbox',await verifier.getAddress());
        await assert.rejects(deploy('Gh0stLockbox.sol','Gh0stLockbox',ZeroAddress));
        await (await token.give(who,amount)).wait();
        await (await token.approve(await box.getAddress(),amount)).wait();
        await assert.rejects(box.deposit.staticCall(amount-1n,arqRecipient));
        const receipt=await (await box.deposit(amount,arqRecipient)).wait();
        const event=receipt.logs.map(l=>box.interface.parseLog(l)).find(e=>e?.name==='Deposited');
        assert.deepEqual([...event.args],[1n,who,arqRecipient,amount,amount/scale]);
        assert.equal(await box.reserve(),amount);
        await assert.rejects(box.release.staticCall('0x02'));
        await (await box.release('0x01')).wait();
        assert.equal(await token.balanceOf(historicalSender),units*scale);
        assert.equal(await token.balanceOf(historicalAlias),0n);
        assert.equal(await box.reserve(),amount-units*scale);
        await assert.rejects(box.release.staticCall('0x01'));
    } finally { await dev.disconnect(); }
});

test('pilot verifies a mined smart-account deposit and fixes the Robinhood return address',async()=>{
    const c=compile(),dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true}});
    const exactReturn='0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6';
    const amount=1_000_000n*10n**18n,depositUnits=amount/10n**9n;
    // Read the burn amount from the same GH0ST Wallet envelope checked by the Rust ledger.
    const burn=fs.readFileSync(path.resolve(__dirname,'../../crates/state/src/fixtures/bridge/burn.wire'));
    const actionOffset=2+32+32+4*8+16;
    assert.equal(burn[actionOffset],10);
    assert.equal('0x'+burn.subarray(actionOffset+21,actionOffset+41).toString('hex'),exactReturn.toLowerCase());
    const units=burn.readBigUInt64LE(actionOffset+41)+(burn.readBigUInt64LE(actionOffset+49)<<64n);
    assert.ok(units>0n && units<depositUnits);
    try {
        const provider=new BrowserProvider(dev);provider.pollingInterval=30;
        const owner=await provider.getSigner(),other=await provider.getSigner(1);
        async function deploy(file,name,...args){
            const a=c[file][name];
            return (await new ContractFactory(a.abi,a.evm.bytecode.object,owner).deploy(...args)).waitForDeployment();
        }
        const tokenArtifact=c['Fixture.sol'].TestToken;
        await dev.request({method:'evm_setAccountCode',params:[tokenAddress,'0x'+tokenArtifact.evm.deployedBytecode.object]});
        const token=new Contract(tokenAddress,tokenArtifact.abi,owner);
        const wallet=await deploy('Fixture.sol','TestWallet'),payer=await wallet.getAddress();
        const verifier=await deploy('Fixture.sol','Fixture',exactReturn,units);
        const box=await deploy('Gh0stLockbox.sol','Gh0stRoundTripLockbox',await verifier.getAddress(),payer,arqRecipient,exactReturn);
        const escrow=await box.getAddress();
        await (await token.give(payer,amount)).wait();
        await assert.rejects(wallet.connect(other).lock.staticCall(escrow,amount,arqRecipient));
        await assert.rejects(box.deposit.staticCall(amount,arqRecipient),/pilot deposit mismatch/);
        await assert.rejects(wallet.lock.staticCall(escrow,amount-1n,arqRecipient),/pilot deposit mismatch/);
        await assert.rejects(wallet.lock.staticCall(escrow,amount,id('other ARQ wallet')),/pilot deposit mismatch/);
        const tx=await wallet.lock(escrow,amount,arqRecipient);
        await tx.wait();
        const receipt=await dev.request({method:'eth_getTransactionReceipt',params:[tx.hash]});
        const block=await dev.request({method:'eth_getBlockByHash',params:[receipt.blockHash,false]});
        assert.deepEqual(block.transactions,[tx.hash]);
        const fields=encodeRlp([toBeHex(BigInt(receipt.status)),toBeHex(BigInt(receipt.cumulativeGasUsed)),
            receipt.logsBloom,receipt.logs.map(l=>[l.address,l.topics,l.data])]);
        const encoded=Number(receipt.type)?concat([toBeHex(Number(receipt.type)),fields]):fields;
        // In a single-transaction block the index zero has trie key RLP(0) = 0x80.
        const leaf=encodeRlp(['0x2080',encoded]);
        assert.equal(keccak256(leaf),block.receiptsRoot);
        const logIndex=receipt.logs.findIndex(l=>l.topics[0]===id('Deposited(uint256,address,bytes32,uint256,uint128)'));
        assert.ok(logIndex>0);
        const proof={transaction_index:0,log_index:logIndex,receipt:encoded,nodes:[leaf]};
        const native=path.resolve(__dirname,'../../target/debug/examples/check_receipt');
        const {spawnSync}=require('node:child_process');
        const build=spawnSync('cargo',['build','--locked','-p','arq-bridge-native','--example','check_receipt'],
            {cwd:path.resolve(__dirname,'../..'),encoding:'utf8'});
        assert.equal(build.status,0,build.stderr);
        function check(changes={},root=block.receiptsRoot,boxAddress=escrow){
            return spawnSync(native,[root,boxAddress],{input:JSON.stringify({...proof,...changes}),encoding:'utf8'});
        }
        const valid=check();assert.equal(valid.status,0,valid.stderr);
        const deposit=JSON.parse(valid.stdout);
        assert.equal(deposit.payer.toLowerCase(),payer.toLowerCase());
        assert.equal(deposit.recipient,arqRecipient);assert.equal(BigInt(deposit.units),depositUnits);
        assert.equal(check({log_index:0}).status,1);
        assert.equal(check({transaction_index:1}).status,1);
        assert.equal(check({},id('unrelated receipts root')).status,1);
        assert.equal(check({},block.receiptsRoot,await owner.getAddress()).status,1);
        await assert.rejects(wallet.lock.staticCall(escrow,amount,arqRecipient),/pilot deposit mismatch/);
        await assert.rejects(box.release.staticCall('0x03'),/pilot return wallet mismatch/);
        assert.equal(await box.reserve(),amount);
        await (await box.connect(other).release('0x01')).wait();
        assert.equal(await token.balanceOf(exactReturn),units*10n**9n);
        assert.equal(await token.balanceOf(historicalAlias),0n);
        assert.equal(await box.reserve(),amount-units*10n**9n);
        await assert.rejects(box.release.staticCall('0x01'),/invalid burn/);
    } finally {await dev.disconnect();}
});
