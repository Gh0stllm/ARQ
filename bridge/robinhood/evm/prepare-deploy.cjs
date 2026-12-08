// Read-only quotation for the first GH0ST bridge transaction. No wallet keys required.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {ethers} = require('ethers');
const solc = require('solc');

const payer = '0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6';
const token = '0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
const contract = 'ArqEvmBurnVerifier';
const establishedPrice = require('./round-trip-estimate.json');

function compile() {
    assert(solc.version().startsWith('0.8.30+'));
    const sources = {};
    for (const file of fs.readdirSync(__dirname).filter(name=>name.endsWith('.sol'))) {
        sources[file] = {content:fs.readFileSync(path.join(__dirname,file),'utf8')};
    }
    const settings = {viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['evm.bytecode.object']}}};
    const output = JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings}),{
        import:name=>({contents:fs.readFileSync(name.startsWith('@')?require.resolve(name):path.join(__dirname,name),'utf8')}),
    }));
    assert(!output.errors?.some(x=>x.severity==='error'),JSON.stringify(output.errors));
    return '0x'+output.contracts[contract+'.sol'][contract].evm.bytecode.object;
}

async function reconcilePrevious(rpc, previous, hash, nonce, tag, data) {
    assert.equal(previous.from, payer);
    assert.equal(previous.chainId, 4663);
    assert.equal(previous.initCodeKeccak256, ethers.keccak256(data), 'verifier bytecode changed');
    assert.equal(previous.expectedContract, ethers.getCreateAddress({from:payer,nonce:previous.nonce}));
    assert.equal(nonce, previous.nonce + 1, 'reconcile every intervening nonce before refreshing');
    const [tx, receipt, previousCode] = await Promise.all([
        rpc.getTransaction(hash), rpc.getTransactionReceipt(hash), rpc.getCode(previous.expectedContract,tag),
    ]);
    assert(tx && receipt, 'previous transaction has no receipt');
    assert.equal(receipt.blockHash,(await rpc.getBlock(receipt.blockNumber)).hash,'noncanonical receipt');
    assert.equal(tx.from,payer);
    assert.equal(tx.nonce,previous.nonce);
    assert(tx.to && receipt.contractAddress===null, 'inspect the earlier contract creation first');
    assert.equal(previousCode,'0x','previous verifier already has code');
    return {nonce:tx.nonce,hash:tx.hash,block:receipt.blockNumber,to:tx.to,valueETH:ethers.formatEther(tx.value),status:receipt.status};
}

// Locate nonce consumption by historical account state. The primary RPC independently
// authenticates the transaction, canonical block hash, receipt, and unused CREATE address.
async function reconcileRange(rpc, previous, next, head, tag, data) {
    assert(next >= previous.nonce, 'RPC is behind the last reviewed nonce');
    if(next === previous.nonce)return previous.previousTransaction;
    const archive = new ethers.JsonRpcProvider('https://robinhood.drpc.org',4663,{batchMaxCount:1,cacheTimeout:-1});
    let last=previous.previousTransaction, firstBlock=previous.block;
    try {
        assert.equal(BigInt(await archive.send('eth_chainId',[])),4663n);
        for(let n=previous.nonce;n<next;n++){
            let lo=firstBlock,hi=head;
            while(lo<hi){
                const mid=Math.floor((lo+hi)/2);
                const count=BigInt(await archive.send('eth_getTransactionCount',[payer,ethers.toQuantity(mid)]));
                if(count>BigInt(n))hi=mid;else lo=mid+1;
            }
            const block=await rpc.send('eth_getBlockByNumber',[ethers.toQuantity(lo),true]);
            const tx=block.transactions.find(t=>t.from.toLowerCase()===payer.toLowerCase() && BigInt(t.nonce)===BigInt(n));
            assert(tx,'cannot identify the confirmed transaction that used nonce '+n);
            const candidate={...previous,nonce:n,expectedContract:ethers.getCreateAddress({from:payer,nonce:n})};
            last=await reconcilePrevious(rpc,candidate,tx.hash,n+1,tag,data);
            firstBlock=lo;
        }
    } finally {archive.destroy();}
    return last;
}

async function main() {
    const args=process.argv.slice(2);
    const live=args.length===2 && args[0]==='--live';
    assert(!args.length || live || (args.length===3 && args[0]==='--reconcile'),'invalid quotation arguments');
    const previous=args.length ? JSON.parse(fs.readFileSync(args[1],'utf8')) : null;
    const data=live?previous.transaction.data:compile();
    if(previous){
        assert.equal(previous.initCodeKeccak256,ethers.keccak256(data),'unexpected deployment bytecode');
        assert.equal(previous.from,payer);
        assert.equal(previous.chainId,4663);
    }
    const rpc = new ethers.JsonRpcProvider(process.env.ROBINHOOD_MAINNET_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com',4663,{batchMaxCount:1});
    try {
        assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n);
        const block = await rpc.getBlock('latest');
        const tag = ethers.toQuantity(block.number);
        const [code,nonce,pending,balance,gasPrice,gas] = await Promise.all([
            rpc.getCode(payer,tag),rpc.getTransactionCount(payer,tag),rpc.getTransactionCount(payer,'pending'),
            rpc.getBalance(payer,tag),rpc.send('eth_gasPrice',[]),rpc.send('eth_estimateGas',[{from:payer,data},tag]),
        ]);
        assert.equal(code,'0x','contract account requires its own deployment flow');
        assert.equal(nonce,pending,'resolve pending wallet transaction first');
        const expected = ethers.getCreateAddress({from:payer,nonce});
        assert.equal(await rpc.getCode(expected,tag),'0x','deployment address already in use');
        const gh = new ethers.Contract(token,['function balanceOf(address) view returns(uint256)'],rpc);
        const tokens = await gh.balanceOf(payer,{blockTag:tag});
        assert(tokens >= ethers.parseEther('1000000'),'pilot principal missing');
        const estimated = BigInt(gas);
        const unitPrice = BigInt(gasPrice);
        const limit = (estimated*110n+99n)/100n;
        let priceLimit = (unitPrice*125n+99n)/100n;
        const lockbox=previous?.stage==='lockbox';
        const spentGas=lockbox?BigInt(establishedPrice.stages.verifier.execution)+BigInt(establishedPrice.stages.verifier.posting):0n;
        const total=(BigInt(establishedPrice.totalGas)-spentGas)*unitPrice;
        let previousTransaction;
        if(previous) {
            previousTransaction=live ? await reconcileRange(rpc,previous,nonce,block.number,tag,data) : await reconcilePrevious(rpc,previous,args[2],nonce,tag,data);
            const previousCap=BigInt(previous.deploymentCapWei || BigInt(previous.transaction.gas)*BigInt(previous.transaction.maxFeePerGas));
            const allowedPrice=previousCap/limit;
            if(allowedPrice<priceLimit)priceLimit=allowedPrice;
            assert(priceLimit>=unitPrice,'current fees exceed the previous deployment cap');
        }
        assert(balance>=limit*priceLimit,'insufficient ETH for this deployment');
        console.log(JSON.stringify({
            network:'Robinhood mainnet',chainId:4663,block:block.number,blockHash:block.hash,createdAt:new Date().toISOString(),
            previousTransaction,deploymentCapWei:String(previous?.deploymentCapWei || (previous?BigInt(previous.transaction.gas)*BigInt(previous.transaction.maxFeePerGas):limit*priceLimit)),estimatedRouteShortfallETH:ethers.formatEther(total>balance?total-balance:0n),
            ...(lockbox?{stage:'lockbox',verifier:previous.verifier,entry:previous.entry,returnWallet:previous.returnWallet}:{}),
            purpose:lockbox?'Deploy the GH0ST lockbox':'Deploy the ARQ burn verifier and its two verification contracts',from:payer,nonce,expectedContract:expected,
            initCodeKeccak256:ethers.keccak256(data),estimatedGas:String(estimated),sampleGasPriceWei:String(unitPrice),
            estimatedDeploymentETH:ethers.formatEther(estimated*unitPrice),maximumDeploymentETH:ethers.formatEther(limit*priceLimit),
            estimatedRouteETH:ethers.formatEther(total),walletETH:ethers.formatEther(balance),walletGH0ST:ethers.formatEther(tokens),
            transaction:{from:payer,chainId:'0x1237',nonce:ethers.toQuantity(nonce),value:'0x0',gas:ethers.toQuantity(limit),maxFeePerGas:ethers.toQuantity(priceLimit),maxPriorityFeePerGas:'0x0',data},
        },null,2));
    } finally {rpc.destroy();}
}

main().catch(err=>{console.error(err.shortMessage||err.message);process.exitCode=1;});
