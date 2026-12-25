export function splitReturn(gross:string,charge:string,remaining:string,outstanding:string) {
  const parse=(s:string)=>{
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(s)) throw Error('Use up to two decimal places.')
    const [whole,part='']=s.split('.')
    return BigInt(whole+part.padEnd(2,'0'))
  }
  const format=(n:bigint)=>{const s=n.toString().padStart(3,'0');return s.slice(0,-2)+'.'+s.slice(-2)}
  const g=parse(gross), fee=parse(charge), limit=parse(remaining),due=parse(outstanding)
  if(due>limit||g>limit||fee>=g)throw Error('Review the invoice balance, return and cancellation charge.')
  const net=g-fee, offset=due<net?due:net
  return {gross:format(g),fee:format(fee),net:format(net),offset:format(offset),refund:format(net-offset),left:format(due-offset)}
}
