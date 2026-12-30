import Link from 'next/link'

export default function InvoiceRef({value,back='',compact=false}:{value?:string|null;back?:string;compact?:boolean}){
  const no=value?.trim() || ''
  if(!/^(SI|PI)-[0-9]+$/.test(no)) return <>{compact?null:value}</>
  const kind=no.startsWith('PI-')?'purchase':'sales'
  return <Link prefetch={false} className="aima-invoice-ref" style={{color:'#096b62',fontWeight:700,textDecoration:'underline',textUnderlineOffset:3}}
    href={'/accounts/invoice-register?kind='+kind+'&number='+no+back} aria-label={'Open invoice '+no}>{compact?'View invoice':no}</Link>
}
