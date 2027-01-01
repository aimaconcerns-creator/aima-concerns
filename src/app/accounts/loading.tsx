export default function AccountsLoading(){
  return <div role="status" style={{background:'#f2f7f6',padding:'32px',color:'#103e42',minHeight:'70vh'}}>
    <strong>AIMA CONCERNS</strong><p>Loading accounts…</p>
    <progress aria-label="Loading accounts" style={{accentColor:'#16776b',width:'min(100%,320px)'}}/>
  </div>
}
