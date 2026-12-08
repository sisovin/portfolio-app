'use client';
import Link from 'next/link';
import {useState,useEffect,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import {api} from '@/lib/api';

function Shell({title,children}:{title:string;children:React.ReactNode}) {
  return <section className="shell section"><div className="mx-auto max-w-md"><div className="card grid gap-5"><p className="eyebrow">Account security</p><h1 className="serif text-4xl">{title}<span className="dot">.</span></h1>{children}<Link href="/user/login" className="muted text-sm">Return to sign in</Link></div></div></section>;
}
export function VerifyEmail() {
  const params=useSearchParams(), token=params.get('token')||'';
  const [message,setMessage]=useState('Verifying your email address…'),[error,setError]=useState(false);
  useEffect(()=>{if(token){api('/auth/verify-email/confirm',{method:'POST',body:JSON.stringify({token})}).then(()=>setMessage('Your email is verified. You can now sign in.')).catch(e=>{setError(true);setMessage((e as Error).message)})}else{setError(true);setMessage('Verification token is missing.')}},[token])
  return <Shell title="Email verification"><p role={error?'alert':'status'} className={error?'error':'muted'}>{message}</p></Shell>;
}
export function ForgotPassword() {
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setMessage('');setError('');try{const data=Object.fromEntries(new FormData(e.currentTarget));const r=await api<{message:string}>('/auth/password/forgot',{method:'POST',body:JSON.stringify(data)});setMessage(r.message)}catch(e){setError((e as Error).message)}}
  return <Shell title="Reset your password"><form method="post" onSubmit={submit} className="grid gap-4"><label className="label">Email address<input className="field" name="email" type="email" required maxLength={254}/></label>{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="success">{message}</p>}<button className="btn primary">Send recovery link</button></form></Shell>;
}
export function ResetPassword() {
  const params=useSearchParams(), token=params.get('token')||'';
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setMessage('');setError('');const values=Object.fromEntries(new FormData(e.currentTarget));if(values.password!==values.confirmPassword){setError('Passwords do not match.');return}try{await api('/auth/password/reset',{method:'POST',body:JSON.stringify({token,password:values.password})});setMessage('Your password has been changed. All previous sessions have been revoked.')}catch(e){setError((e as Error).message)}}
  return <Shell title="Choose a new password"><form method="post" onSubmit={submit} className="grid gap-4"><label className="label">New password<input className="field" name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label><label className="label">Confirm password<input className="field" name="confirmPassword" type="password" minLength={12} maxLength={128} required autoComplete="new-password"/></label>{error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="success">{message}</p>}<button className="btn primary" disabled={!token}>Save new password</button></form></Shell>;
}
