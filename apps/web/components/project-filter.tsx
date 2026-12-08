'use client';

import {useMemo,useState} from 'react';
import type {Item} from '@/lib/api';
import {ProjectCard} from './public';

const defaultCategories=[
  'Books Edition',
  'Business Plan',
  'Programming Codes',
  'AI Contents',
  'AI Agent Automation'
];

export default function ProjectFilter({items}:{items:Item[]}){
  const [selected,setSelected]=useState<string|null>(null);
  const categories=useMemo(()=>{
    const custom=items
      .map(item=>(item.label||'').trim())
      .filter(Boolean)
      .filter(label=>!defaultCategories.some(category=>category.toLowerCase()===label.toLowerCase()));
    return [...defaultCategories,...Array.from(new Set(custom)).sort((a,b)=>a.localeCompare(b))];
  },[items]);
  const shown=items.filter(item=>selected===null||(item.label||'').trim().toLowerCase()===selected.toLowerCase());
  return <>
    <div className="mb-10 flex flex-wrap gap-2" aria-label="Project concept categories">
      <button className={'btn '+(selected===null?'primary':'secondary')} aria-pressed={selected===null} onClick={()=>setSelected(null)}>All Concepts</button>
      {categories.map(category=><button key={category} className={'btn '+(selected===category?'primary':'secondary')} aria-pressed={selected===category} onClick={()=>setSelected(category)}>{category}</button>)}
    </div>
    <div className="grid gap-8 md:grid-cols-2">
      {shown.map(item=><ProjectCard key={item.id} item={item} index={items.indexOf(item)} wide/>)}
    </div>
    {!shown.length&&<p className="muted">No published concepts in this category yet.</p>}
  </>;
}
