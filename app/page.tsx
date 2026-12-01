'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db, firebaseConfigured } from '@/lib/firebase';
import { CalendarDays, Check, CheckCheck, CloudSun, Copy, Download, History, ListChecks, LoaderCircle, MessageCircle, Plus, ShoppingCart, Sparkles, Users, Wallet, Weight, X, TentTree, Trash2, Save, Cloud, ClipboardCheck, LogOut, PanelLeftClose, PanelLeftOpen, Search, Heart, Route, Home as HomeIcon } from 'lucide-react';
import TravelDashboard from '@/components/TravelDashboard';
import type { TripCover } from '@/lib/tripCover';
import TripItinerary from '@/components/TripItinerary';
import { normalizeActivities, type TripActivity } from '@/lib/itinerary';
import TripChat, { parseChatInvitation } from '@/components/TripChat';
import TripPacking from '@/components/TripPacking';
import WeatherAdvice from '@/components/WeatherAdvice';
import { addAdviceItem } from '@/lib/addAdviceItem';
import PackingPreview, { type PackingDraftItem } from '@/components/PackingPreview';
import BagPacking from '@/components/BagPacking';
import PrepReminders from '@/components/PrepReminders';
import ReminderPeek from '@/components/ReminderPeek';
import { useLanguage } from '@/lib/i18n';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AccountMenu from '@/components/AccountMenu';
import NewTripDialog from '@/components/NewTripDialog';
import NotificationCenter from '@/components/NotificationCenter';
import { errorKey } from '@/lib/messages';
import { usePacking } from '@/lib/usePacking';
import { isCurrentAssignment, packingItemName, reconcilePacking, requiredQuantity, type TemplateSelection } from '@/lib/packing';
import { packingTemplates } from '@/lib/packingTemplates';
import MemberRemovalDialog from '@/components/MemberRemovalDialog';
import AccommodationModeSelect from '@/components/AccommodationModeSelect';
import ForgottenItemCheck from '@/components/ForgottenItemCheck';
import NextCheckCard from '@/components/NextCheckCard';
import { useTravelChecks } from '@/lib/useTravelChecks';
import { normalizeTravelSettings, snapshotPackedAssignments, type AccommodationMode, type TravelTripSettings } from '@/lib/travelChecks';
import { checklistNames, customChecklistFallback, localTripDate, removeWorkspaceTrip, tripCreationError } from '@/lib/tripCreation';
import { beginWorkspaceWrite, createWorkspaceSync, finishWorkspaceWrite, receiveWorkspaceSnapshot, workspaceSyncErrorNotice, type WorkspaceSync } from '@/lib/workspaceSync';

type ItemStatus = 'Owned' | 'Need to buy' | 'Purchased' | 'Packed';
type Item = { quantity?:number; id:string; name:string; category:string; status:ItemStatus; assignee:string; weight:number; price:number; paidBy:string; comment:string; dueDate:string; receiptUrl:string; bagId?:string; bagLocation?:string };
type Member = { id:string; name:string };
type Expense = {id:string;name:string;amount:number;payer:string};
type Bag = {id:string;name:string;photoUrl:string;verified:boolean};
type Trip = TravelTripSettings & Partial<TripCover> & { activities?:TripActivity[]; pendingPacking?:TemplateSelection[]; id:string; name:string; type:string; location:string; startDate:string; endDate:string; prepStartDate?:string; people:number; budget:number; members:Member[]; items:Item[]; expenses:Expense[]; bags:Bag[]; sharedChatId?:string; inviteCode?:string; createdAt:string };
type Workspace = { trips:Trip[]; activeTripId:string; history:Trip[] };
const templates:Record<string,string[]> = {
  Camping:['Tent','Sleeping bag','Sleeping mat','Flashlight','Portable charger','Water bottle','First aid kit','Rain jacket','Cooking set','Trash bags'],
  'Overseas travel':['Passport','Flight tickets','Wallet','Phone charger','Travel adapter','Clothes','Toiletries','Medication','Travel insurance details'],
  Beach:['Swimwear','Towel','Sunscreen','Sunglasses','Water bottle','Sandals','Change of clothes'],
  Hiking:['Hiking shoes','Water bottle','Trail snacks','First aid kit','Rain jacket','Map / offline map','Headlamp','Warm layer'],
  'School event':['Student ID','Notebook','Pens','Laptop','Charger','Water bottle','Lunch','Umbrella']
};
const uid = () => Math.random().toString(36).slice(2,10);
const newItem = (name:string, category='General'):Item => ({id:uid(),name,category,status:'Need to buy',assignee:'Unassigned',weight:0,price:0,paidBy:'',comment:'',dueDate:'',receiptUrl:''});
const normalizeTrip=(t:any):Trip=>({...t,...normalizeTravelSettings(t),activities:normalizeActivities(t.activities),items:(t.items||[]).map((i:any)=>({...newItem(i.name||'Item'),...i,bagId:i.bagId||'',bagLocation:i.bagLocation||''})),members:t.members||[],expenses:t.expenses||[],bags:t.bags||[]});
const normalizeWorkspace=(data:any):Workspace=>({...data,trips:(data.trips||[]).map(normalizeTrip),activeTripId:data.activeTripId||'',history:(data.history||[]).map(normalizeTrip)});
const seed:Workspace = { trips:[{id:'demo-trip',name:'Osaka Camping Weekend',type:'Camping',location:'Osaka, Japan',startDate:new Date(Date.now()+7*86400000).toISOString().slice(0,10),endDate:new Date(Date.now()+9*86400000).toISOString().slice(0,10),prepStartDate:new Date(Date.now()+4*86400000).toISOString().slice(0,10),people:3,budget:15000,members:[{id:'m1',name:'Han'},{id:'m2',name:'Aki'},{id:'m3',name:'Yuki'}],items:templates.Camping.map((n,i)=>({...newItem(n,'Camping'),status:i<3?'Owned':'Need to buy',assignee:['Han','Aki','Yuki'][i%3],weight:[2.5,1.4,0.8,0.3,0.2,0.6,0.4,0.3,1.2,0.2][i],price:[0,0,0,1200,1800,500,900,1800,2500,300][i],paidBy:i===3?'Aki':''})),expenses:[],bags:[],createdAt:new Date().toISOString()}],activeTripId:'demo-trip',history:[]};
export default function Home(){
 const {language,setLanguage,t:tr,date}=useLanguage();
 const router=useRouter();
 const [sidebarCollapsed,setSidebarCollapsed]=useState(false);
 const [tripSearch,setTripSearch]=useState('');
 const [workspaceUid,setWorkspaceUid]=useState('');
 const [searchOpen,setSearchOpen]=useState(false);
 const [loggingOut,setLoggingOut]=useState(false);

 const yen=(n:number)=>new Intl.NumberFormat(language==='ja'?'ja-JP':'en-US',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(n||0);
 const [workspace,setWorkspace]=useState<Workspace>(seed); const [ready,setReady]=useState(false); const [user,setUser]=useState<User|null>(null); const [remoteLoaded,setRemoteLoaded]=useState(false); const [remoteError,setRemoteError]=useState(false); const [tab,setTab]=useState('Overview'); const [newName,setNewName]=useState(''); const [newType,setNewType]=useState('Camping'); const [newLocation,setNewLocation]=useState('Osaka, Japan'); const [newStart,setNewStart]=useState(new Date(Date.now()+7*86400000).toISOString().slice(0,10)); const [newEnd,setNewEnd]=useState(new Date(Date.now()+9*86400000).toISOString().slice(0,10)); const [newBudget,setNewBudget]=useState('15000'); const [itemName,setItemName]=useState(''); const [memberName,setMemberName]=useState(''); const [expenseName,setExpenseName]=useState(''); const [expenseAmount,setExpenseAmount]=useState(''); const [expensePayer,setExpensePayer]=useState(''); const [notice,setNotice]=useState('');
 const [noticeParams,setNoticeParams]=useState<Record<string,string|number>>({});
 const [newMemberNames,setNewMemberNames]=useState('');
 const [isCustomTripType,setIsCustomTripType]=useState(false);
 const newTravelers=newMemberNames.split('\n').map(name=>name.trim()).filter(Boolean);
 const [memberToRemove,setMemberToRemove]=useState<Member|null>(null);
 const applyingDraft=useRef('');
 const [rosterScope,setRosterScope]=useState('');
 const bootstrappingRoster=useRef('');
 const automaticRecalculation=useRef('');
 const [newAccommodationMode,setNewAccommodationMode]=useState<AccommodationMode>('single');
 const [showCreateTrip,setShowCreateTrip]=useState(false);
 const [tripDraft,setTripDraft]=useState<Trip|null>(null);
 const [draftItems,setDraftItems]=useState<PackingDraftItem[]>([]);
 const [draftLoading,setDraftLoading]=useState(false);
 const [draftError,setDraftError]=useState('');
 const active=workspace.trips.find(t=>t.id===workspace.activeTripId) || workspace.trips[0];
 const minTripDate=localTripDate();
 const minEndDate=newStart>minTripDate?newStart:minTripDate;
 const packingUid=user?.uid || (firebaseConfigured ? '' : 'local-owner');
 const workspaceReady=ready && !!user && !user.isAnonymous && workspaceUid===user.uid;
 const workspaceSync=useRef<WorkspaceSync<Workspace>|null>(null);
 const workspaceState=useRef({uid:workspaceUid,ready:workspaceReady,value:workspace});
 workspaceState.current={uid:workspaceUid,ready:workspaceReady,value:workspace};
 const packingScope=workspaceReady && active && packingUid ? active.sharedChatId || packingUid + '_' + active.id : '';
 const packing=usePacking(packingScope,active?.id || '',active?.sharedChatId || '',packingUid,active?.members || [],active?.bags || []);
 const itemChecks=useTravelChecks(packingScope,active?.id || '',packingUid,packing,{...active,startDate:active?.startDate || '',endDate:active?.endDate || ''});
 const travelMembers=packing.loaded && packing.data ? packing.data.members.filter(m=>m.active!==false) : active?.members || [];
 const memberAdmin=!!packing.data && (packing.data.ownerUid===packingUid || packing.data.adminUids.includes(packingUid));
 const updateTrip=(fn:(trip:Trip)=>Trip)=>setWorkspace(w=>({...w,trips:w.trips.map(t=>t.id===w.activeTripId?fn(t):t)}));
 const updateTripCover=(tripId:string,cover:TripCover)=>setWorkspace(w=>({...w,trips:w.trips.map(trip=>{
   if(trip.id!==tripId)return trip;
   const {coverImageAttribution: previousAttribution,...rest}=trip;
   return {...rest,...cover};
 })}));
 useEffect(()=>{
   if(!firebaseConfigured || !auth || !db){router.replace('/login');return;}
   const unsubscribe=onAuthStateChanged(auth, currentUser=>{
     if(!currentUser || currentUser.isAnonymous){
       setUser(null);
       router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
       return;
     }
     setUser(currentUser);
   });
   return ()=>unsubscribe();
 },[router]);
 useEffect(()=>{
   setRemoteLoaded(false);setRemoteError(false);setReady(false);setWorkspaceUid('');
   workspaceSync.current=null;
   if(!firebaseConfigured || !db || !user || user.isAnonymous)return;
   const accountUid=user.uid;
   const sync=createWorkspaceSync<Workspace>(accountUid);
   workspaceSync.current=sync;
   let cancelled=false;
   const current=()=>!cancelled && workspaceSync.current===sync && auth?.currentUser?.uid===accountUid;
   const ref=doc(db,'users',accountUid,'workspace','main');
   const unsubscribe=onSnapshot(ref,snap=>{
     if(!current())return;
     const data=snap.exists()?normalizeWorkspace(snap.data()):seed;
     const latest=workspaceState.current;
     const next=receiveWorkspaceSnapshot(sync,data,snap.exists(),latest.ready&&latest.uid===accountUid?latest.value:undefined);
     if(next===null)return;
     setWorkspace(next);setWorkspaceUid(accountUid);setRemoteLoaded(true);setReady(true);
   },failure=>{
     if(!current())return;
     let savedWorkspace=seed;
     try{const saved=localStorage.getItem(`motteku-workspace:${accountUid}`);if(saved){const parsed=normalizeWorkspace(JSON.parse(saved));if(Array.isArray(parsed.trips))savedWorkspace=parsed;}}catch{}
     setWorkspace(savedWorkspace);setWorkspaceUid(accountUid);setRemoteError(true);setNotice(workspaceSyncErrorNotice(failure));setRemoteLoaded(true);setReady(true);
   });
   return ()=>{cancelled=true;if(workspaceSync.current===sync)workspaceSync.current=null;unsubscribe();};
 },[user?.uid]);
 useEffect(()=>{
   if(!workspaceReady||!firebaseConfigured||!db||!user||auth?.currentUser?.uid!==user.uid||!remoteLoaded)return;
   const accountUid=user.uid;
   const sync=workspaceSync.current;
   if(!sync||sync.uid!==accountUid)return;
   try{localStorage.setItem(`motteku-workspace:${accountUid}`,JSON.stringify(workspace));}catch{}
   if(remoteError)return;
   const write=beginWorkspaceWrite(sync,workspace);
   if(!write)return;
   const ref=doc(db,'users',accountUid,'workspace','main');
   const current=()=>workspaceSync.current===sync&&auth?.currentUser?.uid===accountUid;
   const failed=(failure:unknown)=>{finishWorkspaceWrite(sync,write,false);if(!current())return;setRemoteError(true);setNotice(workspaceSyncErrorNotice(failure));};
   try{void setDoc(ref,workspace,{merge:true}).then(()=>{finishWorkspaceWrite(sync,write,true);},failed);}catch(failure){failed(failure);}
 },[workspace,workspaceReady,user?.uid,remoteLoaded,remoteError]);
 const expenses=active?.expenses||[];
 const templateSelections:TemplateSelection[]=packing.loaded && packing.data ? packing.data.items.filter(i=>i.template).map(i=>({template:i.template!,...(i.customName?{customName:i.name}:{})})) : active?.pendingPacking || [];
 const stats=useMemo(()=>{const currentPackingRows=packing.loaded && packing.data ? packing.data.assignments.filter(a=>packing.data!.items.some(item=>isCurrentAssignment(item,a))) : [];if(!active)return {total:0,packed:0,need:0,weight:0,spent:0};return {total:active.items.length+currentPackingRows.length,packed:active.items.filter(i=>i.status==='Packed').length+currentPackingRows.filter(a=>a.status==='packed').length,need:active.items.filter(i=>i.status==='Need to buy').length,weight:active.items.reduce((s,i)=>s+(Number(i.weight)||0),0),spent:active.items.reduce((s,i)=>s+((['Purchased','Packed'].includes(i.status)?Number(i.price)||0:0)),0)}},[active,packing.data,packing.loaded]);
 const addTrip=async()=>{
   if(draftLoading)return;
   const inputType=newType.trim();
   const type=Object.keys(packingTemplates).find(key=>key.toLocaleLowerCase()===inputType.toLocaleLowerCase()||tr(key)===inputType)||inputType;
   const validation=tripCreationError({type,destination:newLocation,startDate:newStart,endDate:newEnd,members:newTravelers});
   if(validation){setDraftError(validation);return;}
   setDraftLoading(true);setDraftError('');
   try{
     const trip:Trip={accommodationMode:newAccommodationMode,stays:[],id:uid(),name:newName.trim()||tr(type),type,location:newLocation.trim(),startDate:newStart,endDate:newEnd,prepStartDate:newStart,people:newTravelers.length,budget:Number(newBudget)||0,members:newTravelers.map(name=>({id:uid(),name})),items:[],expenses:[],bags:[],createdAt:new Date().toISOString()};
     if(packingTemplates[type])setDraftItems(packingTemplates[type].map(template=>({id:template.id,name:'',quantity:requiredQuantity(template,trip.members.length),template})));
     else{
       let names=customChecklistFallback.map(name=>tr(name));
       try{
         const response=await fetch('/api/advice',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),body:JSON.stringify({mode:'checklist',language,trip:{name:trip.name,type,location:trip.location,startDate:trip.startDate,endDate:trip.endDate,people:trip.people},weather:null,items:[]})});
         const data=await response.json();
         const generated=checklistNames(data.result?.suggestedItems);
         if(!response.ok||!data.configured||!generated.length)throw new Error('Could not generate checklist.');
         names=generated;
       }catch{setDraftError('AI checklist is unavailable. Review the starter items or add your own.');}
       setDraftItems(names.map(name=>({id:uid(),name,quantity:1})));
     }
     setTripDraft(trip);
   }catch(error){setDraftError(errorKey(error,'Suggestions could not be generated.'));}
   finally{setDraftLoading(false);}
 };
 const confirmTrip=()=>{
   if(!tripDraft||!draftItems.length||draftItems.some(i=>(!i.template&&!i.name.trim())||!Number.isSafeInteger(i.quantity)||i.quantity<1))return;
   const trip:Trip={...tripDraft,pendingPacking:draftItems.map(i=>({template:i.template || {id:'custom-'+i.id,nameKey:'Custom item',category:'General',type:'shared',quantityRule:'fixed',fixedQuantity:i.quantity,unitKey:'unit.items'},...(i.name.trim()?{customName:i.name.trim()}:{})})),items:[]};
   setWorkspace(w=>({...w,trips:[trip,...w.trips],activeTripId:trip.id}));
   setTripDraft(null);setDraftItems([]);setDraftError('');setNewName('');setShowCreateTrip(false);setTab('Packing list');setNotice('Trip and confirmed packing list saved.');
 };
 useEffect(()=>{
   if(!active?.pendingPacking?.length||!packing.loaded||!packing.data||packing.busy||!memberAdmin||rosterScope!==packingScope||applyingDraft.current===active.id)return;
   const id=active.id;
   applyingDraft.current=id;
   try{
     const next=reconcilePacking(packing.data,travelMembers,packingScope,packingUid,active.pendingPacking);
     void packing.commitPlan(next).then(saved=>{
       if(saved)setWorkspace(w=>({...w,trips:w.trips.map(trip=>trip.id===id?{...trip,pendingPacking:[]}:trip)}));
     });
   }catch(error){packing.setError(errorKey(error,'Check your input.'));}
 },[active?.id,active?.pendingPacking,packing.loaded,packing.busy,memberAdmin,rosterScope]);
 useEffect(()=>{
   if(!active||!packing.loaded||!packing.data||packing.busy||!memberAdmin||rosterScope===packingScope||bootstrappingRoster.current===packingScope)return;
   bootstrappingRoster.current=packingScope;
   // Import previously registered members once; never resurrect a deliberately deactivated member.
   const missing=active.members.filter(member=>!packing.data!.members.some(old=>old.id===member.id));
   if(!missing.length){setRosterScope(packingScope);return;}
   try{
     const next=reconcilePacking(packing.data,[...travelMembers,...missing],packingScope,packingUid);
     void packing.commitPlan(next).then(saved=>{if(saved)setRosterScope(packingScope);});
   }catch(error){packing.setError(errorKey(error,'Check your input.'));}
 },[active?.id,packing.loaded,packing.busy,memberAdmin,rosterScope]);
 useEffect(()=>{
   if(!packing.loaded||!packing.data||packing.busy||!memberAdmin||rosterScope!==packingScope||active?.pendingPacking?.length)return;
   try{
     const next=reconcilePacking(packing.data,travelMembers,packingScope,packingUid);
     const metadataChanged=next.items.some(item=>{const old=packing.data!.items.find(i=>i.id===item.id);return !old||old.quantity!==item.quantity||JSON.stringify(old.targetMemberIds)!==JSON.stringify(item.targetMemberIds);});
     if(!metadataChanged&&next.assignments.length===packing.data.assignments.length)return;
     const signature=packingScope+JSON.stringify([travelMembers.map(m=>m.id),next.items.map(i=>[i.id,i.quantity,i.targetMemberIds]),packing.data.assignments.map(a=>a.id)]);
     if(automaticRecalculation.current===signature)return;
     automaticRecalculation.current=signature;
     void packing.commitPlan(next);
   }catch(error){packing.setError(errorKey(error,'Check your input.'));}
 },[packing.data,packing.loaded,packing.busy,memberAdmin,rosterScope,active?.pendingPacking]);
 const changeStatus=(id:string,status:ItemStatus)=>updateTrip(t=>({...t,items:t.items.map(i=>i.id===id?{...i,status}:i)}));
 const addItem=()=>{if(!itemName.trim())return;updateTrip(t=>({...t,items:[...t.items,newItem(itemName.trim(),t.type)]}));setItemName('');};
 const assignFairly=()=>{if(!travelMembers.length)return;let idx=0;updateTrip(t=>({...t,items:t.items.map(i=>{if(i.assignee==='Unassigned'||!travelMembers.some(m=>m.name===i.assignee)){const assignee=travelMembers[idx%travelMembers.length].name;idx++;return {...i,assignee};}return i;})}));setNotice('Unassigned items were distributed across members.');};
 const addMember=async()=>{
   if(!memberName.trim()||!active||!packing.loaded||!packing.data||!memberAdmin||packing.busy)return;
   try{
     const nextMembers=[...travelMembers,{id:uid(),name:memberName.trim()}];
     const next=reconcilePacking(packing.data,nextMembers,packingScope,packingUid);
     if(await packing.commitPlan(next)){updateTrip(t=>({...t,members:nextMembers.map(m=>({id:m.id,name:m.name})),people:nextMembers.length}));setMemberName('');}
   }catch(error){packing.setError(errorKey(error,'Check your input.'));}
 };
 const confirmMemberRemoval=async()=>{
   if(!memberToRemove||!packing.loaded||!packing.data||!memberAdmin||travelMembers.length<=1)return;
   const nextMembers=travelMembers.filter(m=>m.id!==memberToRemove.id);
   const next=reconcilePacking(packing.data,nextMembers,packingScope,packingUid);
   if(await packing.commitPlan(next)){
     updateTrip(t=>({...t,members:nextMembers.map(m=>({id:m.id,name:m.name})),people:nextMembers.length,items:t.items.map(i=>i.assignee===memberToRemove.name?{...i,assignee:'Unassigned'}:i)}));
     setMemberToRemove(null);
   }
 };
 useEffect(()=>{setMemberToRemove(null);},[active?.id]);
 const finishTrip=()=>{setWorkspace(w=>({...w,history:[{...active,members:travelMembers.map(m=>({id:m.id,name:m.name})),people:travelMembers.length,pendingPacking:templateSelections},...w.history],trips:w.trips.filter(t=>t.id!==active.id),activeTripId:w.trips.find(t=>t.id!==active.id)?.id||''}));setNotice('Trip moved to history.');};
 const deleteActiveTrip=()=>{
   if(!active||!window.confirm(tr('Remove this trip from your workspace? Shared chats and other members are kept.')))return;
   const id=active.id;
   setWorkspace(current=>removeWorkspaceTrip(current,id));
   setTab('Overview');setNotice('Trip deleted.');
 };
  const handleJoinedChat = (roomId: string, code: string, roomName: string) => {
    setWorkspace((current) => {
      const existing = current.trips.find((trip) => trip.sharedChatId === roomId);
      if (existing) {
        return {
          ...current,
          activeTripId: existing.id,
          trips: current.trips.map((trip) => trip.id === existing.id ? { ...trip, inviteCode: code } : trip),
        };
      }
      const joinedTrip: Trip = {
        id: uid(), name: roomName || tr("Shared group"), type: "Shared trip",
        location: "", startDate: "", endDate: "", prepStartDate: "",
        people: 1, budget: 0,
        members: [{ id: user?.uid || uid(), name: user?.displayName || user?.email?.split("@")[0] || "Me" }],
        items: [], expenses: [], bags: [], sharedChatId: roomId, inviteCode: code,
        createdAt: new Date().toISOString(),
      };
      return { ...current, trips: [joinedTrip, ...current.trips], activeTripId: joinedTrip.id };
    });
    setTab("Group chat");
  };
  const toggleSidebar = () =>
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("motteku-sidebar-collapsed", String(next));
      } catch {}
      return next;
    });
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      if (auth) await signOut(auth);
      router.replace("/login");
    } catch {
      setLoggingOut(false);
      setNotice("Could not log out. Please try again.");
    }
  };
  useEffect(() => {
    try {
      setSidebarCollapsed(
        localStorage.getItem("motteku-sidebar-collapsed") === "true",
      );
    } catch {}
  }, []);
  useEffect(() => {
    const incoming = parseChatInvitation(window.location.href);
    let pending = incoming;
    try {
      if (incoming) {
        sessionStorage.setItem("motteku-pending-chat-invite", JSON.stringify(incoming));
      } else {
        const saved = JSON.parse(sessionStorage.getItem("motteku-pending-chat-invite") || "null");
        if (saved && typeof saved.roomId === "string" && typeof saved.code === "string") {
          pending = parseChatInvitation(`${window.location.origin}/?joinChat=${encodeURIComponent(saved.roomId)}&inviteCode=${encodeURIComponent(saved.code)}`);
        }
      }
    } catch {}
    if (pending) setTab("Group chat");
  }, []);
 const tripCreationForm = <section className="panel create-panel" id="create-trip">
   <div className="panel-head"><div><h3 id="create-trip-title">{tr('Create a new trip')}</h3><p>{tr('Choose a template or enter a custom trip type. Review the checklist before saving.')}</p></div><Plus className="muted-icon"/></div>
   <fieldset disabled={draftLoading || !!tripDraft} className="trip-details"><form className="create-form" onSubmit={e=>{e.preventDefault();void addTrip();}}>
     <label>{tr('Trip name')}<input maxLength={200} value={newName} onChange={e=>setNewName(e.target.value)} placeholder={tr('e.g. Summer beach trip')}/></label>
     <label>{tr('Trip type')}<select value={isCustomTripType ? '' : newType} onChange={e=>{setIsCustomTripType(e.target.value==='');setNewType(e.target.value);}}>
       {Object.keys(templates).map(type=><option key={type} value={type}>{tr(type)}</option>)}
       <option value="">{tr('Custom trip type')}</option>
     </select></label>
     {isCustomTripType && <label>{tr('Custom trip type')}<input value={newType} onChange={e=>setNewType(e.target.value)} required maxLength={60}/></label>}
     <label>{tr('Destination')}<input required maxLength={200} value={newLocation} onChange={e=>setNewLocation(e.target.value)} placeholder={tr('Example: Osaka, Japan')}/></label>
     <label>{tr('Start date')}<input type="date" required min={minTripDate} value={newStart} onChange={e=>{const value=e.target.value;if(value&&value<minTripDate){setDraftError('Start date must be today or later.');return;}setNewStart(value);if(value&&newEnd<value)setNewEnd(value);setDraftError('');}}/></label>
     <label>{tr('End date')}<input type="date" required min={minEndDate} value={newEnd} onChange={e=>{const value=e.target.value;if(value&&value<minEndDate){setDraftError('End date must be on or after the start date.');return;}setNewEnd(value);setDraftError('');}}/></label>
     <AccommodationModeSelect value={newAccommodationMode} onChange={setNewAccommodationMode}/>
     <label>{tr('Group budget (¥)')}<input type="number" min="0" value={newBudget} onChange={e=>setNewBudget(e.target.value)}/></label>
     <label>{tr('Participant names (one per line)')}<textarea required value={newMemberNames} onChange={e=>setNewMemberNames(e.target.value)} placeholder={tr('Example member names')}/><small>{tr('Members: {count}',{count:newTravelers.length})}</small></label>
     <button className="primary" type="submit" disabled={draftLoading}>{draftLoading?<LoaderCircle className="spin" size={16}/>:<Sparkles size={16}/>} {tr(draftLoading?'Generating checklist…':packingTemplates[newType.trim()]?'Generate template preview':'Generate checklist preview')}</button>
   </form></fieldset>
   {draftError&&<p role="status">{tr(draftError)}</p>}
   {tripDraft&&<PackingPreview items={draftItems} setItems={setDraftItems} onConfirm={confirmTrip} onCancel={()=>{setTripDraft(null);setDraftItems([]);setDraftError('');}}/>}
 </section>;
 const nav=[['Overview',HomeIcon],['Itinerary',Route],['Packing list',ListChecks],['Bags & photos',ClipboardCheck],['Item check',ClipboardCheck],['Group chat',MessageCircle],['Reminders',CalendarDays],['Members',Users],['Budget',Wallet],['Weather & AI',CloudSun],['History',History]] as const;
 if(!workspaceReady)return <main className="loading"><LoaderCircle className="spin" size={28}/> {tr('Loading Motteku…')}</main>;
  return <main className="app-shell dashboard-shell">
      <aside
        className={sidebarCollapsed ? "sidebar sidebar-collapsed" : "sidebar"}
      >
        <div className="sidebar-header">
          <div className="brand">
            <div className="brand-mark">
              <TentTree size={25} />
              <button
                className="sidebar-toggle"
                type="button"
                onClick={toggleSidebar}
                title={tr(
                  sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar",
                )}
                aria-label={tr(
                  sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar",
                )}
                aria-expanded={!sidebarCollapsed}
                aria-controls="workspace-navigation"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen size={18} />
                ) : (
                  <PanelLeftClose size={18} />
                )}
              </button>
            </div>
            <div className="brand-copy">
              <b>Motteku</b>
              <small>{tr("Pack together, go further")}</small>
            </div>
          </div>
        </div>
        <div className="sidebar-scroll">
          <div className="workspace-label">{tr("WORKSPACE")}</div>
          <nav id="workspace-navigation" aria-label={tr("WORKSPACE")}>
            {nav.map(([label, Icon]) => (
              <button
                key={label}
                className={`nav-item ${tab === label ? "selected" : ""}`}
                title={tr(label)}
                aria-current={tab === label ? "page" : undefined}
                onClick={() => setTab(label)}
              >
                <Icon size={18} />
                <span>{tr(label==='Overview'?'Home':label)}</span>
                {label === "Packing list" && active && (
                  <em>{active.items.length + (packing.loaded ? packing.data?.items.length || 0 : 0)}</em>
                )}
              </button>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer"><div className="sidebar-travel-note"><Heart size={23} fill="currentColor"/><span>{tr("Let’s make great memories!")}</span></div>
          <div className="sidebar-bottom">
            <div className="sync-dot" />
            <span>
              {tr(
                firebaseConfigured && user && !remoteError
                  ? "Firebase connected mode"
                  : "Local demo mode",
              )}
            </span>
            <small>
              {tr(
                firebaseConfigured && user && !remoteError
                  ? "Changes sync to Firestore"
                  : "Data saved in this browser",
              )}
            </small>
          </div>
          <button
            className="logout-button"
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title={tr(loggingOut ? "Signing out…" : "Log out")}
            aria-label={tr(loggingOut ? "Signing out…" : "Log out")}
          >
            <LogOut size={18} />
            <span>{tr(loggingOut ? "Signing out…" : "Log out")}</span>
          </button>
        </div>
      </aside>
      <section className="main-area">
        <header className="topbar dashboard-topbar">
          <div className="dashboard-search-wrap" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setSearchOpen(false)}}>
            <form className="dashboard-search" role="search" onSubmit={e=>{e.preventDefault();const match=workspace.trips.find(t=>(t.name+' '+t.location).toLocaleLowerCase().includes(tripSearch.trim().toLocaleLowerCase()));if(match&&!packing.busy){setWorkspace(w=>({...w,activeTripId:match.id}));setTab('Overview');setSearchOpen(false);setTripSearch('')}}}>
              <Search size={21} aria-hidden="true"/><input aria-label={tr('Search your trips')} placeholder={tr('Search your trip…')} value={tripSearch} onFocus={()=>setSearchOpen(true)} onChange={e=>{setTripSearch(e.target.value);setSearchOpen(true)}} onKeyDown={e=>{if(e.key==='Escape')setSearchOpen(false)}} aria-controls="dashboard-trip-results"/>
            </form>
            {searchOpen&&!!tripSearch.trim()&&<div className="dashboard-search-results" id="dashboard-trip-results">{workspace.trips.filter(t=>(t.name+' '+t.location).toLocaleLowerCase().includes(tripSearch.trim().toLocaleLowerCase())).map(t=><button type="button" key={t.id} disabled={packing.busy} onClick={()=>{setWorkspace(w=>({...w,activeTripId:t.id}));setTab('Overview');setTripSearch('');setSearchOpen(false)}}><b>{t.name}</b><small>{t.location}</small></button>)}{!workspace.trips.some(t=>(t.name+' '+t.location).toLocaleLowerCase().includes(tripSearch.trim().toLocaleLowerCase()))&&<p role="status">{tr('No matching trips.')}</p>}</div>}
          </div>
          <div className="top-actions"><Link className="auth-link" href="/trips">{tr("Your trips")}</Link>
            <NotificationCenter
              trips={workspace.trips}
              accountId={user?.uid || "local"}
              onOpen={(tripId, nextTab) => {
                setWorkspace((w) => ({ ...w, activeTripId: tripId }));
                setTab(nextTab);
              }}
            />
            {(!user || user.isAnonymous) && (
              <Link className="auth-link" href="/login">
                {tr("Log in")}
              </Link>
            )}
            <select
              aria-label={tr("Select trip")}
              disabled={packing.busy} value={active?.id || ""}
              onChange={(e) =>
                setWorkspace((w) => ({ ...w, activeTripId: e.target.value }))
              }
            >
              {workspace.trips.length ? (
                workspace.trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))
              ) : (
                <option value="">{tr("No active trip")}</option>
              )}
            </select>
            <select
              className="language-select"
              aria-label={tr("Language")}
              value={language}
              onChange={(e) => setLanguage(e.target.value as "ja" | "en")}
            >
              <option value="ja">{tr("Japanese")}</option>
              <option value="en">{tr("English")}</option>
            </select>
            <NewTripDialog open={showCreateTrip} onOpenChange={setShowCreateTrip} busy={draftLoading}>{tripCreationForm}</NewTripDialog>
            {user && !user.isAnonymous && (
              <AccountMenu key={user.uid} user={user} onLogout={handleLogout} loggingOut={loggingOut} />
            )}
          </div>
        </header>
        {tab!=='Overview'&&(<div className="dashboard-page-heading">
            <div className="eyebrow">
              {tr("YOUR NEXT ADVENTURE STARTS HERE")}
            </div>
            <h1>
              {tr(
                tab === "Overview"
                  ? "Trip overview"
                  : tab === "Itinerary"
                    ? "Trip itinerary"
                  : tab === "Packing list"
                    ? "Packing checklist"
                    : tab === "Bags & photos"
                      ? "Bags & item locations"
                      : tab === "Item check" ? "Item check" : tab === "Group chat"
                        ? "Trip group chat"
                        : tab === "Reminders"
                          ? "Preparation reminders"
                          : tab === "Members"
                            ? "Your travel crew"
                            : tab === "Budget"
                              ? "Budget & expenses"
                              : tab === "Weather & AI"
                                ? "Weather & smart advice"
                                : "Trip history",
              )}
            </h1>
          </div>)}

  {active&&tab!=='Reminders'&&<ReminderPeek tripName={active.name} startDate={active.startDate} prepStartDate={active.prepStartDate} onOpen={()=>setTab('Reminders')}/>}
  {notice&&<div className="notice"><span>{tr(notice,noticeParams)}</span><button onClick={()=>setNotice('')} aria-label={tr("Dismiss")}><X size={16}/></button></div>}
  {packing.error && tab!=='Packing list' && <p className="notice" role="alert">{tr(packing.error)}</p>}
  {memberToRemove && packing.loaded && packing.data && travelMembers.length>1 && <MemberRemovalDialog data={packing.data} next={reconcilePacking(packing.data,travelMembers.filter(m=>m.id!==memberToRemove.id),packingScope,packingUid)} removed={packing.data.members.filter(m=>m.id===memberToRemove.id)} legacyCount={active.items.filter(i=>i.assignee===memberToRemove.name).length} busy={packing.busy} onCancel={()=>setMemberToRemove(null)} onConfirm={()=>void confirmMemberRemoval()}/>}
  {!active&&tab!=='History'&&tab!=='Group chat'?<section className="empty-state"><TentTree size={42}/><h2>{tr("Ready to plan your next trip?")}</h2><p>{tr("Create a trip below to start your packing list.")}</p></section>:active&&<>
  {tab==='Overview'&&<Fragment key={active.id}>
    <TravelDashboard trip={active} packed={stats.packed} total={stats.total} spent={stats.spent} onNavigate={setTab} onDeleteTrip={deleteActiveTrip} coverAccountId={remoteError ? undefined : user?.uid} onChangeCover={cover=>updateTripCover(active.id,cover)}/>
    <NextCheckCard controller={itemChecks} packedCount={packing.data ? snapshotPackedAssignments(packing.data).length : 0} onOpen={()=>setTab('Item check')}/>
  </Fragment>}
  {tab==='Itinerary'&&<TripItinerary key={active.id} trip={active} onChange={activities=>updateTrip(t=>({...t,activities}))}/>}
  {tab==='Packing list'&&<><TripPacking packing={packing} tripType={active.type} key={`${active.id}:${active.sharedChatId||''}`} tripId={active.id} roomId={active.sharedChatId} userUid={user?.uid} members={travelMembers} bags={active.bags||[]} legacyItems={active.items}/><details className="panel legacy-packing"><summary>{tr("Legacy checklist / shopping management")}</summary>  <section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Everything you need to bring")}</h3><p>{tr("Track ownership, shopping, weight and responsibility.")}</p></div><span className="count-badge">{active.items.length} {tr('items')}</span></div><form className="add-row" onSubmit={e=>{e.preventDefault();addItem()}}><input placeholder={tr("Add an item, e.g. portable charger")} value={itemName} onChange={e=>setItemName(e.target.value)}/><button className="primary" type="submit"><Plus size={16}/> {tr("Add item")}</button></form><div className="table-wrap"><table><thead><tr><th>{tr("Item")}</th><th>{tr("Status")}</th><th>{tr("Assigned to")}</th><th>{tr("Weight (kg)")}</th><th>{tr("Price (¥)")}</th><th>{tr("Comment")}</th><th></th></tr></thead><tbody>{active.items.map(i=><tr key={i.id}><td><b>{i.name}{(i.quantity||1)>1?` x ${i.quantity}`:null}</b><small className="cell-sub">{tr(i.category)}</small></td><td><select className={`status-select status-${i.status.replaceAll(' ','-').toLowerCase()}`} value={i.status} onChange={e=>changeStatus(i.id,e.target.value as ItemStatus)}>{(['Owned','Need to buy','Purchased','Packed'] as ItemStatus[]).map(s=><option key={s} value={s}>{tr(s)}</option>)}</select></td><td><select value={i.assignee} onChange={e=>updateTrip(t=>({...t,items:t.items.map(x=>x.id===i.id?{...x,assignee:e.target.value}:x)}))}><option value="Unassigned">{tr("Unassigned")}</option>{travelMembers.map(m=><option key={m.id}>{m.name}</option>)}</select></td><td><input className="table-input number" type="number" min="0" step="0.1" value={i.weight} onChange={e=>updateTrip(t=>({...t,items:t.items.map(x=>x.id===i.id?{...x,weight:Number(e.target.value)}:x)}))}/></td><td><input className="table-input number" type="number" min="0" step="1" value={i.price} onChange={e=>updateTrip(t=>({...t,items:t.items.map(x=>x.id===i.id?{...x,price:Number(e.target.value)}:x)}))}/></td><td><input className="table-input" placeholder={tr("Add note…")} value={i.comment} onChange={e=>updateTrip(t=>({...t,items:t.items.map(x=>x.id===i.id?{...x,comment:e.target.value}:x)}))}/></td><td><button className="icon-button danger" aria-label={tr("Delete {name}",{name:i.name})} onClick={()=>updateTrip(t=>({...t,items:t.items.filter(x=>x.id!==i.id)}))}><Trash2 size={15}/></button></td></tr>)}</tbody></table></div><div className="bottom-actions"><button className="soft-button" onClick={assignFairly}><Users size={16}/> {tr("Auto-assign unassigned")}</button><button className="soft-button" onClick={()=>{const csv=[['Item','Quantity','Type','Status','Assigned to','Weight (kg)','Price (¥)','Comment'].map(label=>tr(label)).join(','),...active.items.map(i=>[i.name,i.quantity||1,tr(i.category),tr(i.status),i.assignee==='Unassigned'?tr('Unassigned'):i.assignee,i.weight,i.price,i.comment].map(v=>`"${String(v).replaceAll('"','""')}"`).join(','))].join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'}));a.download='motteku-packing-list.csv';a.click();URL.revokeObjectURL(a.href)}}><Download size={16}/> {tr("Export CSV")}</button></div></section></details></>}
   {tab==='Bags & photos'&&<BagPacking bags={active.bags||[]} items={active.items} chatId={active.sharedChatId} userUid={user?.uid} onBagsChange={bags=>{updateTrip(t=>({...t,bags}));if(memberAdmin)void packing.mutate(current=>({...current,bags}),(batch,parent)=>batch.update(parent,{bags,bagIds:bags.map(b=>b.id)}));}} onItemChange={(id,bagId,location)=>updateTrip(t=>({...t,items:t.items.map(i=>i.id===id?{...i,bagId,bagLocation:location}:i)}))} onSharedPlanChange={(bags,placements)=>updateTrip(t=>({...t,bags,items:t.items.map(i=>{const shared=placements.find(p=>p.name.toLowerCase()===i.name.toLowerCase());return shared?{...i,bagId:shared.bagId,bagLocation:shared.bagLocation}:i})}))} onNotice={setNotice}/>}

   {tab==='Item check'&&<ForgottenItemCheck key={active.id} controller={itemChecks} packing={packing.data} uid={packingUid} startDate={active.startDate} endDate={active.endDate}/>}
   {tab==='Reminders'&&<PrepReminders tripName={active.name} startDate={active.startDate} prepStartDate={active.prepStartDate} memberCount={travelMembers.length} onPrepDate={date=>updateTrip(t=>({...t,prepStartDate:date}))} onNotice={setNotice}/>}
   {tab==='Members'&&<div className="content-grid"><section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Travel crew")}</h3><p>{tr("Add members and assign items fairly.")}</p></div><Users className="muted-icon"/></div><form className="add-row" onSubmit={e=>{e.preventDefault();addMember()}}><input placeholder={tr("Member name")} value={memberName} onChange={e=>setMemberName(e.target.value)}/><button className="primary" disabled={!memberAdmin || !packing.loaded || packing.busy}><Plus size={16}/> {tr("Add member")}</button></form><div className="crew-list">{travelMembers.map((m,idx)=><div className="crew-card" key={m.id}><span className={`avatar avatar-${idx%5} big-avatar`}>{m.name.slice(0,1).toUpperCase()}</span><div className="crew-info"><b>{m.name}</b><small>{tr("{count} assigned items",{count:active.items.filter(i=>i.assignee===m.name).length})} · {active.items.filter(i=>i.assignee===m.name).reduce((s,i)=>s+i.weight,0).toFixed(1)} kg</small></div><button className="icon-button danger" onClick={()=>{setMemberToRemove(m)}} disabled={!memberAdmin || !packing.loaded || packing.busy || travelMembers.length<=1} aria-label={tr("Delete {name}",{name:m.name})}><Trash2 size={16}/></button></div>)}</div><button className="primary" onClick={assignFairly}><Users size={16}/> {tr("Auto-assign unassigned items")}</button></section><section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Load balance")}</h3><p>{tr("Compare how much each person carries.")}</p></div><Weight className="muted-icon"/></div>{travelMembers.map(m=>{const kg=active.items.filter(i=>i.assignee===m.name).reduce((s,i)=>s+i.weight,0);const max=Math.max(1,...travelMembers.map(mm=>active.items.filter(i=>i.assignee===mm.name).reduce((s,i)=>s+i.weight,0)));return <div className="load-row" key={m.id}><div><b>{m.name}</b><span>{kg.toFixed(1)} kg</span></div><div className="load-track"><span style={{width:`${kg/max*100}%`}}/></div></div>})}<p className="helper-note">{tr("The auto-assign tool distributes only unassigned items. You can manually change assignments to balance weight more accurately.")}</p></section></div>}
  {tab==='Budget'&&<div className="content-grid"><section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Trip budget")}</h3><p>{tr("Track planned budget and purchased items.")}</p></div><Wallet className="muted-icon"/></div><label className="field-label">{tr("Group budget (¥)")}<input type="number" min="0" value={active.budget} onChange={e=>updateTrip(t=>({...t,budget:Number(e.target.value)}))}/></label><div className="budget-summary"><div><span>{tr("Total purchased items")}</span><b>{yen(stats.spent)}</b></div><div><span>{tr("Budget remaining")}</span><b className={active.budget-stats.spent<0?'text-danger':''}>{yen(active.budget-stats.spent)}</b></div><div><span>{tr("Equal share per member")}</span><b>{yen(stats.spent/Math.max(1,travelMembers.length))}</b></div></div><div className="progress-line budget-progress"><span style={{width:`${active.budget?Math.min(100,stats.spent/active.budget*100):0}%`}}/></div><p className="helper-note">{tr("Purchased total counts the price of items marked “Purchased” or “Packed”. Mark an item as Purchased after buying it.")}</p></section><section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Expense log")}</h3><p>{tr("Record who paid for shared purchases.")}</p></div><Wallet className="muted-icon"/></div><form className="expense-form" onSubmit={e=>{e.preventDefault();if(!expenseName.trim()||Number(expenseAmount)<=0)return;updateTrip(t=>({...t,expenses:[...(t.expenses||[]),{id:uid(),name:expenseName.trim(),amount:Number(expenseAmount),payer:expensePayer||t.members[0]?.name||'Me'}]}));setExpenseName('');setExpenseAmount('');}}><input placeholder={tr("Expense name")} value={expenseName} onChange={e=>setExpenseName(e.target.value)}/><input placeholder={tr("Amount (¥)")} type="number" min="1" value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)}/><select value={expensePayer} onChange={e=>setExpensePayer(e.target.value)}><option value="">{tr("Paid by…")}</option>{travelMembers.map(m=><option key={m.id}>{m.name}</option>)}</select><button className="primary"><Plus size={16}/> {tr("Add")}</button></form>{expenses.length===0?<div className="empty-inline">{tr("No expenses recorded yet. Add a purchase above.")}</div>:<><div className="expense-list">{expenses.map(x=><div className="expense-row" key={x.id}><div><b>{x.name}</b><small>{tr("Paid by {name}",{name:x.payer})}</small></div><strong>{yen(x.amount)}</strong><button className="icon-button danger" onClick={()=>updateTrip(t=>({...t,expenses:(t.expenses||[]).filter(y=>y.id!==x.id)}))}><Trash2 size={15}/></button></div>)}</div><div className="settlement"><h4>{tr("Equal split summary")}</h4><p>{tr("Total: {total} ÷ {count} people = {share} per person.",{total:yen(expenses.reduce((s,x)=>s+x.amount,0)),count:Math.max(1,travelMembers.length),share:yen(expenses.reduce((s,x)=>s+x.amount,0)/Math.max(1,travelMembers.length))})}</p>{travelMembers.map(m=>{const paid=expenses.filter(x=>x.payer===m.name).reduce((s,x)=>s+x.amount,0);const share=expenses.reduce((s,x)=>s+x.amount,0)/Math.max(1,travelMembers.length);return <div className="settle-row" key={m.id}><span>{m.name}</span><span>{tr("Paid {amount}",{amount:yen(paid)})}</span><b className={paid-share>=0?'text-green':'text-danger'}>{tr(paid-share>=0?"Gets back {amount}":"Owes {amount}",{amount:yen(Math.abs(paid-share))})}</b></div>})}</div></>}</section></div>}
  {tab==='Weather & AI'&&<WeatherAdvice
    key={active.id}
    trip={{id:active.id,name:active.name,type:active.type,location:active.location,startDate:active.startDate,endDate:active.endDate,people:travelMembers.length}}
    items={[...(packing.loaded ? packing.data?.items || [] : []).map(item=>({name:packingItemName(item,tr),type:item.type,quantity:item.quantity})),...active.items.map(item=>({name:item.name,quantity:item.quantity,status:item.status}))]}
    onDestinationChange={label=>updateTrip(t=>({...t,location:label}))}
    onAddItem={(name,type)=>addAdviceItem(packing,packingScope,packingUid,name,type)}
    canAddItems={memberAdmin && packing.loaded && !packing.busy}
    adding={packing.busy}
  />}
  </>}
   {tab === "Group chat" && (
          <TripChat
            tripId={active?.id || ""}
            chatId={active?.sharedChatId}
            inviteCode={active?.inviteCode}
            userUid={user?.uid}
            userName={user?.displayName || user?.email?.split("@")[0] || ""}
            tripName={active?.name || tr("Shared group")}
            onRoomChange={(id, code) => {
              if (!active) return;
              setWorkspace((current) => ({
                ...current,
                trips: current.trips.map((trip) => trip.id === active.id ? { ...trip, sharedChatId: id, inviteCode: code } : trip),
              }));
            }}
            onJoinedRoom={handleJoinedChat}
            onNotice={setNotice}
          />
        )}
   {tab==='History'&&<section className="panel page-panel"><div className="panel-head"><div><h3>{tr("Past trips")}</h3><p>{tr("Copy a previous packing list and reuse it.")}</p></div><History className="muted-icon"/></div>{workspace.history.length===0?<div className="empty-inline">{tr("Completed trips will appear here when you finish a trip.")}</div>:workspace.history.map(t=><div className="history-card" key={t.id}><div className="history-icon"><ClipboardCheck size={20}/></div><div className="history-info"><b>{t.name}</b><small>{t.location} · {tr("{count} items",{count:t.items.length})} · {date(t.startDate)}</small></div><button className="soft-button" onClick={()=>{const cp={...t,id:uid(),name:`${t.name} (${tr("Copy")})`,pendingPacking:(t.pendingPacking||[]),createdAt:new Date().toISOString(),bags:[],sharedChatId:'',inviteCode:'',items:t.items.map(i=>({...i,id:uid(),status:'Need to buy' as ItemStatus,bagId:'',bagLocation:''}))};setWorkspace(w=>({...w,trips:[cp,...w.trips],activeTripId:cp.id}));setTab('Overview')}}><Copy size={15}/> {tr("Reuse list")}</button><button type="button" className="history-delete" onClick={()=>{if(window.confirm(tr("Delete {name}?",{name:t.name})))setWorkspace(w=>({...w,history:w.history.filter(item=>item.id!==t.id)}))}}><Trash2 size={15}/><span>{tr("Delete")}</span></button></div>)}</section>}
  <footer>{tr("Made for groups who want to spend less time packing and more time exploring.")} <span>{tr("Motteku · Prototype")}</span></footer></section>
 </main>;
}
function Stat({
  icon,
  label,
  value,
  sub,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  color: string;
}) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${color}`}>{icon}</div>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
