import {Detail} from '@/components/detail';export default async function Page({params}:{params:Promise<{slug:string}>}){const {slug}=await params;return <Detail type="projects" slug={slug}/>}
