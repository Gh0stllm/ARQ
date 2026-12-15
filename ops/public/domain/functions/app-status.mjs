// Cached page reachability only. Never send visitor data or call inference endpoints.
export const config = { path: '/app-status' }
const pages = [
  'wallet','bridge','explorer','docs','mine','launch','dex','explorer/validators','explorer/models',
  'phi','gemma','phi/glm-open','gemma/glm','gemma/huihui','phi/dolphin',
  'qwen','gpt','kimi','opus','qwen/public.html','gpt2'
]
async function check(key) {
  const [host,path=''] = key.split('/')
  const url = 'https://' + host + '.arq.fyi/' + path + (path && !path.endsWith('.html') ? '/' : '')
  try {
    const r = await fetch(url, {method:'HEAD', redirect:'error', signal:AbortSignal.timeout(3500)})
    return [key,r.ok && /^text\/html\b/i.test(r.headers.get('content-type') || '')]
  } catch { return [key,false] }
}
export default async request => {
  if (request.method !== 'GET') return new Response(null,{status:405})
  const results = await Promise.all(pages.map(check))
  return Response.json({checkedAt:Date.now(),pages:Object.fromEntries(results)}, {
    headers:{
      'Cache-Control':'public, max-age=15',
      'Netlify-CDN-Cache-Control':'public, s-maxage=60, stale-while-revalidate=30, durable',
      'Netlify-Vary':'query=',
      'X-Content-Type-Options':'nosniff'
    }
  })
}
