import Dashboard from '@/components/dashboard';

export const metadata={title:'Admin dashboard',robots:{index:false,follow:false}};

export default async function Page({searchParams}:{searchParams:Promise<{tab?:string|string[]}>}){
  return <Dashboard role="admin" showSecurity={(await searchParams).tab==='security'}/>;
}
