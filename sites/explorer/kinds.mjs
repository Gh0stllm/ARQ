// Color, motion and caption are shared by live, historical and preview views.
export const modelNames={'opus-distill':'Opus 4.6 Distill','gpt-distill':'GPT-5.2 Distill','kimi-distill':'Kimi 2.5 Distill',gemma:'Gemma',phi:'Phi',qwen:'Qwen',huihui:'Huihui',dolphin:'Dolphin',glm:'GLM Flash','glm-open':'GLM Open'}
export const eventName=b=>[...new Set((b.ai_activity||[]).map(e=>modelNames[e.model]).filter(x=>typeof x==='string'))].join(' + ')
export const types = {
  'model-events':['Model activity','#ffc875','ai','The receipt batch binds prompts and replies to this block without publishing the messages.'],
  'gemma-weights':['Gemma weights','#c9a4fa','ai','A chunk of the Gemma 3 4B image and its Merkle proof share this block with payments.'],
  'phi-weights':['Phi weights','#78eed5','ai','A chunk of the Phi-4 Mini image and its Merkle proof share this block with payments.'],
  'transfer-batch':['Transfer batch','#ffb25f','payment','Multiple signed transfers settle together.'],
  transfer:['Transfer','#ffc276','payment','A native ARQ payment moves between two addresses.'],
  'qwen-step':['Qwen inference','#68f7c3','ai','Each validator computes the next token IDs from the committed prefix. The block records a step alongside payments.'],
  'qwen-model':['Qwen model','#96caff','ai','A payment block also carries one of the 34 parts of the model.'],
  qwen:['Qwen proof','#57efce','ai','A Merkle root commits signed answers alongside a native payment.'],
  'gpt2-inference':['GPT-2 inference','#c6a1ff','ai','Validators run twelve transformer layers and commit the generated token IDs.'],
  'gpt2-archive':['GPT-2 weights','#a8b8ff','ai','A batch of contract calls carries pieces of the model.'],
  evm:['EVM execution','#68baff','evm','An Ethereum-format transaction executes on ARQ.'],
  'wgh0st-deposit':['Bridge deposit','#80e4ff','bridge','A Robinhood deposit credits wGH0ST on ARQ.'],
  'wgh0st-burn':['Bridge return','#ff8066','bridge','A burn on ARQ requests a GH0ST release on Robinhood.'],
  'wgh0st-transfer':['wGH0ST transfer','#86dfc1','payment','wGH0ST moves between ARQ accounts.'],
  'wgh0st-register':['wGH0ST registration','#79d9cb','other','An account registers its signing policy with wGH0ST.'],
  deploy:['Contract deployment','#f6b3df','other','A signed transaction installs contract code.'],
  call:['Contract call','#f493c0','other','An account requests execution of a contract.'],
  register:['Registration','#d0ee8b','other','An account registers its signing policy.'],
  rotate:['Key rotation','#b0e898','other','An account changes its signing policy.'],
  bond:['Bond','#d9ce78','other','A validator commits a bond.'],
  unbond:['Unbond','#f5a774','other','A validator requests release of a bond.'],
  evidence:['Evidence','#ff7d83','other','A signed evidence record is submitted.'],
  empty:['Empty block','#98a9c8','other','Validators advance the ledger with no transactions.'],
  block:['Block','#b0b4c6','other','The ledger records a new block.']
}
export const kindOf=b=>b?.ai_activity?.length?'model-events':b?.model_archive?.name==='gemma'?'gemma-weights':b?.model_archive?.name==='phi'?'phi-weights':b?.qwen_execution?(b.qwen_execution.kind==='archive'?'qwen-model':'qwen-step'):b?.qwen?'qwen':Object.hasOwn(types,b?.action)?b.action:'block'
export const color=k=>types[k][1]
export const cat5=b=>b?.profile==='ARQ_CAT5_BLOCK_V1'
export function feeUnit(b){
  if(b.fee_asset)return b.fee_asset
  return (b.evm||b.action?.startsWith('wgh0st-'))?'wGH0ST':'ARQ'
}
