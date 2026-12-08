const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const solc = require('solc');
const ganache = require('ganache');
const { Interface, toQuantity, keccak256, toUtf8Bytes } = require('ethers');

test('1000 stateful withdrawals against the 8 million GH0ST reserve', async () => {
    const name = 'test/FastReserveCases.sol';
    const input = { language: 'Solidity', sources: { [name]: { content: fs.readFileSync(path.join(__dirname,name),'utf8') } },
        settings: { optimizer: { enabled:true, runs:200 }, evmVersion:'shanghai',
            outputSelection: { '*': { '*':['abi','evm.bytecode.object','evm.deployedBytecode.object'] } } } };
    const result=JSON.parse(solc.compile(JSON.stringify(input),{import(file) {
        return {contents:fs.readFileSync(file.startsWith('@')?require.resolve(file):path.join(__dirname,file),'utf8')};
    }}));
    assert.deepEqual((result.errors||[]).filter(entry=>entry.severity==='error'),[]);
    const contracts=result.contracts[name];
    const dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true}});
    const rpc=(method,params=[])=>dev.request({method,params});
    try {
        const [from]=await rpc('eth_accounts');
        const send=async (to,data)=>{
            const hash=await rpc('eth_sendTransaction',[{from,...(to?{to}:{}),data,gas:toQuantity(12000000)}]);
            const receipt=await rpc('eth_getTransactionReceipt',[hash]);
            assert.equal(receipt.status,'0x1',hash);
            return receipt;
        };
        await rpc('evm_setAccountCode',['0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559','0x'+contracts.ReserveTestToken.evm.deployedBytecode.object]);
        const suite=contracts.FastReserveCases, iface=new Interface(suite.abi);
        const deployed=await send(null,'0x'+suite.evm.bytecode.object);
        for(let index=0;index<1000;index++){
            const seed=BigInt(keccak256(toUtf8Bytes('GH0ST fast reserve '+index)));
            await send(deployed.contractAddress,iface.encodeFunctionData('run',[seed]));
        }
        const count=await rpc('eth_call',[{to:deployed.contractAddress,data:iface.encodeFunctionData('completed')},'latest']);
        assert.equal(BigInt(count),1000n);
    } finally {await dev.disconnect();}
});
