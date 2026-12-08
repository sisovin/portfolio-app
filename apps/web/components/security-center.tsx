'use client';
import {useEffect,useState} from 'react';
import {api,type User} from '@/lib/api';

type Session={public_id:string;created_at:number;last_seen_at:number;user_agent:string;expires:number;current:boolean};
type Event={id:number;event:string;metadata:string;created_at:number;actor_user_id?:number;subject_user_id?:number};
type Provider={provider:string;email:string;created_at:number};
export default function SecurityCenter({user}:{user:User}) {
 const [sessions,setSessions]=useState<Session[]>([]),[events,setEvents]=useState<Event[]>([]),[providers,setProviders]=useState<Provider[]>([]);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){const [s,e,p]=await Promise.all([api<Session[]>('/auth/sessions'),api<Event[]>(user.role==='admin'?'/auth/admin/audit':'/auth/events'),api<Provider[]>('/auth/providers')]);setSessions(s);setEvents(e);setProviders(p)}
 useEffect(()=>{refresh().catch(e=>setError((e as Error).message))},[]);
 async function run(action:()=>Promise<unknown>,success:string){setBusy(true);setError('');setNotice('');try{await action();await refresh();setNotice(success)}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const date=(n:number)=>new Date(n).toLocaleString();
 return <div className="grid gap-5">
  <div className="card grid gap-3"><h3 className="serif text-2xl">Email verification</h3><p className="muted text-sm">Your active account has passed the email-verification gate.</p><p className="text-sm font-medium">{user.email}</p><span className="tag w-fit">Verified / active</span></div>
  <div className="card grid gap-4"><div><h3 className="serif text-2xl">Connected accounts</h3><p className="muted text-sm">Link a provider while signed in. Linking never silently merges a different existing account.</p></div>{providers.map(p=><div key={p.provider} className="flex items-center justify-between gap-3 border-b border-stone-100 py-2"><div><p className="font-medium capitalize">{p.provider}</p><p className="muted text-xs">{p.email}</p></div><span className="tag">Connected</span></div>)}{(['google','github'] as const).map(p=><a key={p} className="btn secondary justify-center" href={'/api/auth/oauth/'+p+'/start?intent=link'}>Link {p==='google'?'Google':'GitHub'}</a>)}</div>
  <div className="card grid gap-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="serif text-2xl">Active sessions</h3><p className="muted text-sm">Revoke sessions you no longer recognize.</p></div><button className="btn secondary" disabled={busy} onClick={()=>void run(()=>api('/auth/sessions/revoke-others',{method:'POST'}),'Other sessions revoked.')}>Sign out other devices</button></div>{sessions.map(s=><div key={s.public_id} className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 py-3"><div className="min-w-0"><p className="text-sm font-medium">{s.user_agent||'Unknown browser'} {s.current&&<span className="tag ml-2">This device</span>}</p><p className="muted text-xs">Created {date(s.created_at)} · Last active {date(s.last_seen_at)}</p></div>{!s.current&&<button className="btn secondary" disabled={busy} onClick={()=>void run(()=>api('/auth/sessions/revoke/'+s.public_id,{method:'POST'}),'Session revoked.')}>Revoke</button>}</div>)}</div>
  <div className="card grid gap-3"><h3 className="serif text-2xl">Security activity</h3>{events.length?events.map(e=><div key={e.id} className="border-b border-stone-100 py-2"><p className="text-sm font-medium">{e.event.replaceAll('.',' · ')}</p>{user.role==='admin'&&<p className="muted text-xs">Actor #{e.actor_user_id??'system'} · Subject #{e.subject_user_id??'system'}</p>}<p className="muted text-xs">{date(e.created_at)}</p></div>):<p className="muted text-sm">No recorded security events yet.</p>}</div>
  {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status" className="success">{notice}</p>}
 </div>;
}
