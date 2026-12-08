import {BrowserProvider,Contract,Interface,parseEther,formatEther} from 'ethers';
const payer='0x8D6B11CFdF079e27C17e05Cb7Ea81235887691c6',box='0xa3ef5fe23a59ffcFF0dEca6F89aE3403058c7F44',token='0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559',hub='0x551B77c49c7fc65fe11302aeD38e04a83A426CEB';
const deposit=typeof ARQ_DEPOSIT_REVIEW!=='undefined' && ARQ_DEPOSIT_REVIEW;
const amount=parseEther('1000000'),el=id=>document.getElementById(id);
el('box').textContent=box;el('payer').textContent=payer;
let wallet,quoted;
window.addEventListener('eip6963:announceProvider',event=>{if(event.detail.info.rdns==='io.rabby'||event.detail.info.name==='Rabby Wallet')wallet=event.detail.provider;});
window.dispatchEvent(new Event('eip6963:requestProvider'));
async function inspect(){
 const provider=new BrowserProvider(wallet);
 if(BigInt(await wallet.request({method:'eth_chainId'}))!==4663n)throw Error('Select Robinhood mainnet.');
 const [account]=await wallet.request({method:'eth_accounts'});
 if(account?.toLowerCase()!==payer.toLowerCase())throw Error('Select the paying account shown above.');
 const escrow=new Contract(box,['function verifier() view returns(address)','function robinhoodReceiver() view returns(address)','function payingWallet() view returns(address)','function PRINCIPAL() view returns(uint256)','function depositNonce() view returns(uint256)','function TOKEN() view returns(address)','function arqReceiver() view returns(bytes32)'],provider);
 const asset=new Contract(token,['function allowance(address,address) view returns(uint256)','function balanceOf(address) view returns(uint256)'],provider);
 const [v,d,p,n,used,t,entry,allow,balance]=await Promise.all([escrow.verifier(),escrow.robinhoodReceiver(),escrow.payingWallet(),escrow.PRINCIPAL(),escrow.depositNonce(),escrow.TOKEN(),escrow.arqReceiver(),asset.allowance(payer,box),asset.balanceOf(payer)]);
 if(v!==hub||d!==payer||p!==payer||n!==amount||used!==0n||t!==token||entry!=='0x609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73')throw Error('Lockbox route changed or deposit already mined.');
 if(deposit && allow!==amount)throw Error('Expected an allowance of exactly 1,000,000 GH0ST for this lockbox.');
 if(!deposit && allow!==0n)throw Error('An allowance already exists. Reconcile it before requesting another.');
 if(balance<amount)throw Error('Insufficient GH0ST.');
 const data=deposit ? new Interface(['function deposit(uint256,bytes32)']).encodeFunctionData('deposit',[amount,entry]) : new Interface(['function approve(address,uint256)']).encodeFunctionData('approve',[box,amount]);
 const tx={from:payer,to:deposit?box:token,data,value:'0x0'};
 const gas=(BigInt(await wallet.request({method:'eth_estimateGas',params:[tx]}))*110n+99n)/100n;
 const price=(BigInt(await wallet.request({method:'eth_gasPrice'}))*125n+99n)/100n;
 return {tx:{...tx,chainId:'0x1237',gas:'0x'+gas.toString(16),maxFeePerGas:'0x'+price.toString(16),maxPriorityFeePerGas:'0x0'},cap:gas*price};
}
const key=(deposit?'arq.deposit.':'arq.allowance.')+box;
el('connect').onclick=async()=>{try{if(!wallet)throw Error('Open this page in Opera GX with Rabby enabled.');await wallet.request({method:'eth_requestAccounts'});await wallet.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1237'}]});quoted=await inspect();el('fee').textContent=formatEther(quoted.cap)+' ETH';el('approve').hidden=false;el('status').textContent='Return address verified.';}catch(e){el('status').textContent=e.message;}};
el('approve').onclick=async()=>{el('approve').disabled=true;let requested=false;try{if(localStorage.getItem(key))throw Error('A signing request already exists. Check its receipt before retrying.');const fresh=await inspect();if(fresh.cap>quoted.cap){quoted=fresh;el('fee').textContent=formatEther(fresh.cap)+' ETH';throw Error('Fee changed. Review the updated maximum.');}
 localStorage.setItem(key,'awaiting signature');requested=true;const hash=await wallet.request({method:'eth_sendTransaction',params:[fresh.tx]});localStorage.setItem(key,hash);el('status').textContent=(deposit?'Deposit submitted: ':'Allowance submitted: ')+hash;
 }catch(e){if(requested&&Number(e.code)===4001)localStorage.removeItem(key);el('status').textContent=e.message;}finally{el('approve').disabled=Boolean(localStorage.getItem(key));}};
