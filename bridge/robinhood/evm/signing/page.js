'use strict';
const el = id => document.getElementById(id);
const wallets = new Map();
let quote, connected, busy = false;
function add(id, name, provider) {
    if (!id || wallets.has(id) || !provider?.request) return;
    wallets.set(id, provider);
    el('wallet').add(new Option(name,id));
    if (quote && !busy) el('connect').disabled = false;
}
window.addEventListener('eip6963:announceProvider', e=>{
    const info=e.detail?.info;
    if(info) add(info.uuid,info.name,e.detail.provider);
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
const key = () => 'arq.deploy.'+quote.from+'.'+quote.nonce+'.'+quote.initCodeKeccak256;
function status(message) {el('status').textContent=message;}
function clearConnection() {
    connected=undefined;
    el('review').hidden=true;
    el('connect').hidden=false;
}
el('wallet').onchange=clearConnection;
async function verify(provider) {
    const request=(method,params=[])=>provider.request({method,params});
    if(BigInt(await request('eth_chainId'))!==4663n)throw Error('Select Robinhood mainnet (4663) in this wallet.');
    const [account]=await request('eth_accounts');
    if(!account || account.toLowerCase()!==quote.from.toLowerCase())throw Error('Select the signing account shown above.');
    const [latest,pending,code,accountCode,price,balance]=await Promise.all([
        request('eth_getTransactionCount',[account,'latest']),request('eth_getTransactionCount',[account,'pending']),
        request('eth_getCode',[quote.expectedContract,'latest']),request('eth_getCode',[account,'latest']),
        request('eth_gasPrice'),request('eth_getBalance',[account,'latest']),
    ]);
    if(code!=='0x')throw Error('The expected address already contains code. Check its deployment receipt.');
    const confirmedNonce=BigInt(latest),pendingNonce=BigInt(pending);
    if(pendingNonce!==confirmedNonce)throw Error('Wallet reports confirmed nonce '+confirmedNonce+' and pending nonce '+pendingNonce+'. Wait for the pending transaction to settle.');
    if(confirmedNonce!==BigInt(quote.nonce))throw Error('This quote uses nonce '+quote.nonce+' and your wallet reports '+confirmedNonce+'. Reconcile the intervening transaction and refresh the quote before signing.');
    if(accountCode!=='0x')throw Error('The paying account now has contract code. It needs a fresh deployment quote.');
    if(BigInt(price)>BigInt(quote.transaction.maxFeePerGas))throw Error('Network fees exceed this quote. Request a fresh quote.');
    if(BigInt(balance)<BigInt(quote.transaction.gas)*BigInt(quote.transaction.maxFeePerGas))throw Error('Insufficient ETH for deployment.');
    const estimate=await request('eth_estimateGas',[{from:account,data:quote.transaction.data,value:'0x0'}]);
    if(BigInt(estimate)>BigInt(quote.transaction.gas))throw Error('Gas estimate exceeds this deployment limit.');
}
el('connect').onclick=async()=>{
    if(busy)return;busy=true;
    const provider=wallets.get(el('wallet').value);
    try{
        await provider.request({method:'eth_requestAccounts'});
        if(BigInt(await provider.request({method:'eth_chainId'}))!==4663n){
            await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1237'}]});
        }
        await refreshQuote();
        await verify(provider);
        connected=provider;el('connect').hidden=true;el('review').hidden=false;
        status('Connected. Review the deployment details in your wallet.');
    }catch(e){clearConnection();status(e.message);}
    finally{busy=false;}
};
el('review').onclick=async()=>{
    if(busy||!connected)return;busy=true;el('review').disabled=true;
    let requested=false;
    try{
        if(await refreshQuote()){status('Wallet activity changed the deployment details. Review the updated address and fee above, then continue.');return;}
        if(localStorage.getItem(key()))throw Error('An earlier request exists. Reconcile it before retrying.');
        await verify(connected);
        localStorage.setItem(key(),'awaiting wallet');requested=true;
        status('Check your wallet for the contract deployment.');
        const hash=await connected.request({method:'eth_sendTransaction',params:[quote.transaction]});
        if(!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Wallet returned an unexpected transaction ID.');
        localStorage.setItem(key(),hash);
        status('Submitted. Transaction '+hash);
        await fetch('/receipt',{method:'POST',headers:{'Content-Type':'text/plain'},body:hash});
    }catch(e){
        if(requested && Number(e.code)===4001){localStorage.removeItem(key());requested=false;}
        status(e.message);
    }finally{busy=false;el('review').disabled=requested || Boolean(localStorage.getItem(key()));}
};
async function refreshQuote(){
    const response=await fetch('/live-quote',{cache:'no-store'});
    const next=await response.json();
    if(!response.ok)throw Error(next.error || 'Could not verify the current deployment quote.');
    const changed=quote && (next.nonce!==quote.nonce || BigInt(next.transaction.gas)*BigInt(next.transaction.maxFeePerGas)>BigInt(quote.transaction.gas)*BigInt(quote.transaction.maxFeePerGas));
    quote=next;
    el('heading').textContent=quote.purpose;
    document.title=quote.stage==='lockbox'?'GH0ST lockbox deployment':'ARQ verifier deployment';
    el('description').textContent=quote.stage==='lockbox'
        ? 'This deploys an empty lockbox. Robinhood return wallet: '+quote.returnWallet+'. ARQ receiving address: '+quote.entry+'. Verifier: '+quote.verifier+'.'
        : 'Allow Robinhood to verify ARQ withdrawals.';
    el('account').textContent=quote.from;el('expected').textContent=quote.expectedContract;
    el('fee').textContent=quote.estimatedDeploymentETH+' ETH';el('cap').textContent=quote.maximumDeploymentETH+' ETH';
    el('nonce').textContent=String(quote.nonce);
    el('funding').textContent='Remaining route estimate: '+quote.estimatedRouteETH+' ETH. Wallet balance: '+quote.walletETH+' ETH.'+
        (Number(quote.estimatedRouteShortfallETH)>0?' The round trip needs an estimated additional '+quote.estimatedRouteShortfallETH+' ETH. This deployment is funded.':'');
    if(quote.stage==='instant'){
        document.title='ARQ · Paused escrow deployment';
        el('description').textContent='Robinhood Chain 4663. Deploy an empty, paused escrow. Your account is the guardian. Activation requires a separate handover signed by eight of twelve bridge keys. No approval, deposit or transfer is included.';
        el('funding').textContent='Limits in GH0ST — 10 backing, 1 per withdrawal, 2 over 24 hours. The wallet must show a total maximum fee at or below 0.00007 ETH. Leave unsigned if the fee, nonce or account differs. Creation hash '+quote.initCodeKeccak256;
    }
    return changed;
}
(async()=>{
    await refreshQuote();
    if(!wallets.size && window.ethereum)add('default','Installed browser wallet',window.ethereum);
    const prior=localStorage.getItem(key());
    if(prior){status('Previous deployment request: '+prior+'. Check its status before sending again.');return;}
    el('connect').disabled=!wallets.size;
    status(wallets.size?'Select the wallet that holds the signing account.':'Open this page in your regular browser profile with the Robinhood wallet extension enabled.');
})().catch(e=>status(e.message));
