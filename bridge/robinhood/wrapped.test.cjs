const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const solc = require('solc');
const ganache = require('ganache');
const {BrowserProvider, ContractFactory, id} = require('ethers');

// The local fixture recognizes precisely one deposit and binds its full route.
// It tests token accounting only. It does not authenticate an ARQ certificate.
const fixture = `pragma solidity 0.8.30;
import "./WrappedARQ.sol";
contract Fixture is IDepositVerifier {
    address immutable beneficiary;
    constructor(address who) { beneficiary = who; }
    function verifyDeposit(bytes32 src, bytes32 box, uint256 dst, address token, bytes calldata proof)
        external view returns(bytes32,address,uint128) {
        require(src == keccak256("test genesis") && box == keccak256("test box"));
        require(dst == block.chainid && token == msg.sender);
        require(keccak256(proof) == keccak256(hex"01"));
        return (keccak256("deposit one"), beneficiary, 1000000000);
    }
}`;
const sources = {
    'WrappedARQ.sol': {content: fs.readFileSync(path.join(__dirname,'WrappedARQ.sol'),'utf8')},
    'Fixture.sol': {content: fixture}
};
function compile() {
    const settings = {evmVersion:'shanghai', outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}};
    const output = JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings}),{
        import: name => ({contents:fs.readFileSync(require.resolve(name),'utf8')})
    }));
    assert.deepEqual((output.errors || []).filter(e=>e.severity==='error'), []);
    return output.contracts;
}
test('verified claim, one-time consumption, withdrawal and exact supply',async()=>{
    const compiled = compile();
    const rpc = ganache.provider({logging:{quiet:true},chain:{chainId:31337}});
    try {
        const provider = new BrowserProvider(rpc);
        const signer = await provider.getSigner();
        const recipient = await signer.getAddress();
        async function deploy(file, name, ...args) {
            const c = compiled[file][name];
            const result = await new ContractFactory(c.abi,c.evm.bytecode.object,signer).deploy(...args);
            return result.waitForDeployment();
        }
        const verifier = await deploy('Fixture.sol','Fixture',recipient);
        const source = id('test genesis');
        const token = await deploy('WrappedARQ.sol','WrappedARQ',await verifier.getAddress(),source,id('test box'));
        assert.equal(await token.decimals(),9n);
        assert.equal(await token.totalSupply(),0n);
        await assert.rejects(token.claim.staticCall('0x02'));
        await (await token.claim('0x01')).wait();
        assert.equal(await token.balanceOf(recipient),1000000000n);
        await assert.rejects(token.claim.staticCall('0x01'));
        const destination = id('ARQ wallet');
        const receipt = await (await token.burnToARQ(destination,1000000000n)).wait();
        const withdrawal = receipt.logs.map(l=>token.interface.parseLog(l)).find(l=>l.name==='Withdrawal');
        assert.deepEqual(Array.from(withdrawal.args),[1n,source,destination,recipient,1000000000n]);
        assert.equal(await token.totalSupply(),0n);
        await assert.rejects(token.claim.staticCall('0x01'));
    } finally {
        await rpc.disconnect();
    }
});
