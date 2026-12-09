'use client';

import {useMemo,useState} from 'react';
import type {Item} from '@/lib/api';
import {allConceptsLabel,projectCategories,projectCategoryKey} from '@/lib/project-categories';
import {ProjectCard} from './public';

export default function ProjectFilter({items}:{items:Item[]}){
  const [selected,setSelected]=useState<string|null>(null);
  const categories=useMemo(()=>projectCategories(items),[items]);
  const shown=items.filter(item=>selected===null||projectCategoryKey(item.label)===selected);
  return <>
    <div className="mb-10 flex flex-wrap gap-2" role="group" aria-label="Project concept categories">
      <button className={'btn '+(selected===null?'primary':'secondary')} aria-pressed={selected===null} onClick={()=>setSelected(null)}>{allConceptsLabel}</button>
      {categories.map(([key,label])=><button key={key} className={'btn '+(selected===key?'primary':'secondary')} aria-pressed={selected===key} onClick={()=>setSelected(key)}>{key===projectCategoryKey(allConceptsLabel)?label+' (category)':label}</button>)}
    </div>
    <div className="grid gap-8 md:grid-cols-2">
      {shown.map(item=><ProjectCard key={item.id} item={item} index={items.indexOf(item)} wide/>)}
    </div>
    {!shown.length&&<p className="muted">No published concepts in this category yet.</p>}
  </>;
}
