"use client";

import { useEffect, useState } from "react";
import { ArrowRight, FolderKanban, LogOut, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { LanguageToggle, ThemeToggle } from "@/components/language-provider";
import { rankDisplay, type RankDisplay } from "@/lib/rank-snapshot";

type Project={id:string;brand_name:string;brand_description:string|null;brand_logo_url:string|null;tracking_market:string};

export default function ProjectsPage(){
  const router=useRouter();
  const [projects,setProjects]=useState<Project[]>([]);
  const [latest,setLatest]=useState<Record<string,{date:string;score:number|null;rank:RankDisplay}>>({});
  const [role,setRole]=useState<"superadmin"|"admin"|"viewer"|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [deleteTarget,setDeleteTarget]=useState<Project|null>(null);
  const [confirmName,setConfirmName]=useState("");

  async function load(){
    setLoading(true); setError("");
    const {data:{user}}=await supabase.auth.getUser();
    if(!user){router.replace("/login");return}
    const {data:profile,error:profileError}=await supabase.from("profiles").select("role").eq("id",user.id).single();
    if(profileError||!profile){setError("Your account profile could not be loaded.");setLoading(false);return}
    setRole(profile.role);
    const {data,error}=await supabase.from("projects").select("id,brand_name,brand_description,brand_logo_url,tracking_market").order("brand_name");
    if(error){setError(error.message);setLoading(false);return}
    setProjects(data??[]);
    const ids=(data??[]).map(x=>x.id);
    if(ids.length){
      const {data:metrics}=await supabase.from("visibility_daily").select("project_id,tracking_location,visibility_rank,visibility_score,metric_date,category,rank_population_count,rank_population_status").eq("llm_provider","Overall").eq("category","Overall").in("project_id",ids).order("metric_date",{ascending:false});
      const map:Record<string,{date:string;score:number|null;rank:RankDisplay}>={};
      const projectById=new Map((data??[]).map(project=>[project.id,project]));
      for(const m of metrics??[]){const project=projectById.get(m.project_id);if(project&&m.tracking_location===project.tracking_market&&!map[m.project_id]) map[m.project_id]={date:m.metric_date,score:m.visibility_score,rank:rankDisplay(m)};}
      setLatest(map);
    } else setLatest({});
    setLoading(false);
  }
  useEffect(()=>{load()},[router]);

  const canCreate=role==="superadmin"||role==="admin";

  async function deleteProject(){
    if(!deleteTarget||confirmName!==deleteTarget.brand_name)return;
    setBusy(true);setError("");
    const {error}=await supabase.from("projects").delete().eq("id",deleteTarget.id);
    if(error){setError(error.message)} else {setProjects(v=>v.filter(p=>p.id!==deleteTarget.id));setDeleteTarget(null);setConfirmName("")}
    setBusy(false);
  }

  async function signOut(){await supabase.auth.signOut();router.replace("/login")}

  return <div className="min-h-screen min-w-0 bg-[var(--background)] text-[var(--foreground)]">
    <header className="relative overflow-hidden border-b border-[var(--border)] bg-[var(--lw-dark-serpent)] text-white shadow-[0_10px_35px_rgba(19,48,32,0.16)]">
      <div className="pointer-events-none absolute inset-0 opacity-25 [background-image:linear-gradient(rgba(255,255,255,.055)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.055)_1px,transparent_1px)] [background-size:28px_28px]" />
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[var(--lw-saffaron)]/10 blur-3xl" />
      <div className="relative mx-auto flex min-h-[82px] w-full max-w-[1500px] items-center justify-between gap-4 px-4 py-4 sm:px-7 lg:px-8">
        <h1 className="flex min-w-0 items-center"><img src="/lifeciteai-logo.png" alt="LifeCiteAI" className="h-12 w-auto drop-shadow-[0_4px_8px_rgba(0,0,0,0.35)]" /></h1>
        <div className="flex shrink-0 items-center gap-2">
          {role&&<span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-medium capitalize text-white/70 sm:inline-flex"><ShieldCheck size={13} className="mr-1 inline"/>{role}</span>}
          <><LanguageToggle /><ThemeToggle /></>
        </div>
      </div>
    </header>

    <main className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-8 lg:py-10">
      <header className="flex flex-col gap-5 border-b border-[var(--line)] pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="page-title">Home</h2>
          <p className="page-description mt-2">Your portfolio of company projects in one place. Review the latest AI visibility score and ranking for each company, then open a project for detailed analytics, citations, competitor benchmarks and reporting.</p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <button onClick={signOut} className="platform-btn sm:hidden"><LogOut size={16}/> Log out</button>
        </div>
      </header>

      {error&&<div className="mt-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">{error}</div>}
      {loading?<div className="mt-8 flex min-h-40 items-center justify-center rounded-3xl border border-[var(--line)] bg-[var(--card)] text-sm text-[var(--muted-foreground)]">Loading workspaces…</div>:
      projects.length===0?<div className="mt-8 rounded-3xl border border-dashed border-[var(--line)] bg-[var(--card)] p-12 text-center"><FolderKanban className="mx-auto text-[var(--primary)]" size={38}/><h3 className="mt-4 text-xl font-semibold">No projects available</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--muted-foreground)]">{role==="superadmin"?"Create the first company project to begin tracking AI visibility.":"No projects have been assigned to your account yet."}</p>{canCreate&&<button onClick={()=>router.push("/project-setup")} className="platform-btn platform-btn-primary mt-5"><Plus size={16}/> Create project</button>}</div>:
      <>
        <section className="mt-8">
          <div className="flex items-end justify-between gap-4">
            <div><h2 className="text-3xl font-semibold tracking-tight">Projects</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">Select a project to open its AI visibility workspace.</p></div>
            {canCreate&&<button onClick={()=>router.push("/project-setup")} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-semibold text-[var(--primary-foreground)] transition hover:opacity-90"><Plus size={17}/> New project</button>}
          </div>
          <div className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {projects.map(project=><article key={project.id} className="platform-card group flex cursor-pointer flex-col p-6 transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)]" role="link" tabIndex={0} aria-label={"Open " + project.brand_name + " project"} onClick={() => router.push("/platform/" + project.id)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); router.push("/platform/" + project.id); } }}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-white/70 bg-white font-black text-lg text-[var(--primary)] shadow-sm">{project.brand_logo_url?<img src={project.brand_logo_url} alt="" className="h-full w-full bg-white object-contain p-1.5"/>:"AI"}</div>
                <ArrowRight className="text-[#c3ccc6] transition group-hover:translate-x-1 group-hover:text-[var(--primary)]" size={19}/>
              </div>
              <h3 className="mt-6 text-lg font-semibold">{project.brand_name}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-[var(--muted-foreground)]">{project.brand_description||"Company workspace for AI visibility monitoring, citations, competitors and prompt tracking."}</p>
              <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-[var(--line)] pt-4">
                <div><dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--muted-foreground)]">Last Tracked</dt><dd className="mt-1 text-sm font-semibold">{latest[project.id]?.date??"Not yet"}</dd></div>
                <div><dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--muted-foreground)]">Overall Score</dt><dd className="mt-1 text-sm font-semibold">{latest[project.id]?.score!=null?latest[project.id].score!.toFixed(1)+"%":"N/A"}</dd></div>
                <div><dt className="text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--muted-foreground)]">Overall Rank</dt><dd className="mt-1 text-sm font-semibold">{latest[project.id]?.rank.text??"N/A"}</dd></div>
              </dl>
              <div className="mt-5 flex items-center justify-between gap-3">
                <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[var(--primary)]">{latest[project.id]?"Tracked":"Active"}</span>
                <span className="text-xs font-medium text-[var(--muted-foreground)]">Open workspace <ArrowRight size={14} className="ml-1 inline transition group-hover:translate-x-1"/></span>
              </div>
            </article>)}
          </div>
        </section>
      </>}
    </main>

    {deleteTarget&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-5"><div className="w-full max-w-lg rounded-3xl border border-[var(--line)] bg-[var(--card)] p-7 shadow-2xl"><div className="flex items-start gap-4"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[var(--danger)]"><Trash2 size={20}/></div><div><h3 className="text-2xl font-semibold">Delete “{deleteTarget.brand_name}”?</h3><p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">This permanently removes the project data.</p></div></div><label className="mt-6 block text-sm font-semibold">Type the project name<input value={confirmName} onChange={e=>setConfirmName(e.target.value)} className="platform-input mt-2"/></label><div className="mt-7 flex justify-end gap-3"><button onClick={()=>{setDeleteTarget(null);setConfirmName("")}} className="platform-btn">Cancel</button><button onClick={()=>void deleteProject()} disabled={busy||confirmName!==deleteTarget.brand_name} className="platform-btn platform-btn-danger disabled:opacity-40">{busy?"Deleting…":"Delete project"}</button></div></div></div>}
  </div>
}
