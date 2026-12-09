(() => {
  'use strict';
  const list = document.getElementById('consultationList');
  const status = document.getElementById('consultationStatus');
  const filter = document.getElementById('consultationFilter');
  const search = document.getElementById('consultationSearch');
  const more = document.getElementById('moreConsultations');
  const dialog=document.getElementById('cancelConsultationDialog');
  const cancelForm=document.getElementById('cancelConsultationForm');
  const reason=document.getElementById('cancelConsultationReason');
  const cancelError=document.getElementById('cancelConsultationError');
  const submitCancel=document.getElementById('confirmCancelConsultation');
  const keepMeeting=document.getElementById('keepConsultation');
  const sharedConfirm=document.getElementById('cancelSharedConfirm');
  const meetingViews=new Map();let selectedMeeting=null,cancelling=false;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const states = {confirmed:'Confirmed at booking', pending:'Confirmation pending', uncertain:'Needs checking', cancelled:'Cancelled', rejected:'Not booked'};
  const notifications = {queued:'Queued by CallMeBot', pending:'Waiting for confirmation', sending:'Delivery checking', unconfirmed:'Delivery unconfirmed', not_configured:'CallMeBot not configured', legacy:'Not recorded for older requests'};
  const date = value => value ? new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Dubai', dateStyle:'medium', timeStyle:'short'}).format(new Date(value)) : 'Time not recorded';
  const historyHTML=history=>(history||[]).length?`<section class="meeting-history"><h4>Meeting history</h4><ol>${history.map(h=>`<li><strong>${escape({rescheduled:'Rescheduled',created:'Booking imported',cancelled:'Cancelled',updated:'Details updated',participant_added:'Attendee added'}[h.kind]||'Updated')}</strong><span>${h.kind==='rescheduled'?escape(date(h.previousStart))+' → '+escape(date(h.start)):escape(date(h.start))}</span><small>Detected ${escape(date(h.detectedAt))} · ${h.origin==='admin'?'Admin':'Microsoft Bookings'}${h.details?.reason?' · '+escape(h.details.reason):''}</small></li>`).join('')}</ol></section>`:'';
  let viewMode='simple';try{if(localStorage.getItem('ttt_admin_booking_view_v1')==='detailed')viewMode='detailed';}catch{}
  const stateFilter=document.getElementById('consultationState'),since=document.getElementById('consultationSince'),until=document.getElementById('consultationUntil'),sort=document.getElementById('consultationSort');
  const query=()=>new URLSearchParams({filter:filter.value,search:search.value,status:stateFilter?.value||'',since:since?.value||'',until:until?.value||'',sort:sort?.value||'created_desc'});
  function setView(mode,persist=true){viewMode=mode==='detailed'?'detailed':'simple';list.dataset.bookingView=viewMode;document.querySelectorAll('button[data-booking-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.bookingView===viewMode)));for(const element of list.querySelectorAll('.consultation-card'))element.open=viewMode==='detailed';if(persist)try{localStorage.setItem('ttt_admin_booking_view_v1',viewMode);}catch{}}
  document.querySelectorAll('button[data-booking-view]').forEach(button=>button.addEventListener('click',()=>setView(button.dataset.bookingView)));
  setView(viewMode,false);
  let controller, generation = 0, nextOffset = null, timer;
  function card(item) {
    const c = item.contact||{},a=item.attribution||{source:'Unknown Source'};
    const contact = [c.email && `<a href="mailto:${escape(encodeURIComponent(c.email))}">${escape(c.email)}</a>`, c.phone && `<a href="tel:${escape(encodeURIComponent(c.phone))}">${escape(c.phone)}</a>`].filter(Boolean).join('');
    return `<details ${viewMode==='detailed'?'open':''} class="consultation-card" data-reference="${escape(item.reference)}"><summary><span><strong role="heading" aria-level="2">${escape(c.title || c.name || 'Older website request')}</strong><span>${escape(c.company || 'Company not recorded')}</span></span><span class="consultation-when">${escape(date(item.start))}<small>Dubai, UAE</small></span><span class="meeting-badges"><span class="consultation-state state-${escape(item.state)}">${escape(states[item.state] || item.state)}</span>${item.history?.some(h=>h.kind==='rescheduled')?'<span class="meeting-badge meeting-rescheduled">Rescheduled</span>':''}${item.possibleDuplicate?'<span class="meeting-badge">Possible duplicate</span>':''}${item.workflow?.attendance&&item.workflow.attendance!=='not_recorded'?'<span class="meeting-badge">'+escape(item.workflow.attendance==='no_show'?'No-show':'Attended')+'</span>':''}${['qualified','unqualified'].includes(item.workflow?.qualification)?'<span class="meeting-badge">'+escape(item.workflow.qualification==='qualified'?'Qualified':'Unqualified')+'</span>':''}</span><span class="booking-essential"><small>Phone</small>${escape(c.phone||'Not recorded')}</span><span class="booking-essential"><small>Requested service</small>${escape(item.requestedService||c.context||c.service||'Not recorded')}</span><span class="booking-essential booking-source"><small>Traffic source</small><b>${escape(a.source||'Unknown Source')}</b></span><span class="booking-essential booking-ad"><small>Advertisement${!a.adName&&a.firstTouch?.adName?' · first touch':''}</small><b>${escape(a.adName||a.firstTouch?.adName||(a.adId?'Name unavailable':'Not recorded'))}</b></span></summary><div class="consultation-details"><div class="consultation-contact booking-detailed-only">${contact || '<span>Contact details were not stored for this older request.</span>'}</div><p class="meeting-source booking-detailed-only">Booked through ${escape({website:'the website',admin:'the admin panel',microsoft:'Microsoft Bookings'}[item.source]||'the website')}${c.inviteAttendee===false?' · Link only; no attendee invitation requested.':''}${item.possibleDuplicate?' · This contact has another active booking. Review both before making changes.':''}</p><dl class="booking-detailed-only"><div><dt>Reference</dt><dd>${escape(item.reference)}</dd></div><div><dt>WhatsApp alert</dt><dd>${escape(notifications[item.notification] || 'Not recorded')}${item.notificationDetail ? '<br>'+escape(item.notificationDetail.description)+(item.notificationDetail.status?' · HTTP '+escape(item.notificationDetail.status):'') : ''}</dd></div><div><dt>Submitted</dt><dd>${escape(date(item.createdAt))} · Dubai</dd></div>${c.company ? `<div><dt>Company / business</dt><dd>${escape(c.company)}</dd></div>` : ''}${c.context ? `<div><dt>Interest</dt><dd>${escape(c.context)}</dd></div>` : ''}<div><dt>Visitor’s time zone</dt><dd>${escape(item.timeZone || c.requested?.timeZone || 'Not recorded')}</dd></div><div><dt>Contact permission recorded</dt><dd>${c.consentAt ? escape(date(c.consentAt))+' · Dubai' : c.authorizationBasis==='admin_arranged'?'Arranged by an authorized administrator':'Not recorded on this website'}</dd></div>${(c.answers || []).map(a => `<div><dt>${escape(a.question)}</dt><dd>${escape(a.answer || 'Not provided')}</dd></div>`).join('')}<div><dt>Message / discussion topics</dt><dd>${escape(c.notes || 'Not provided')}</dd></div></dl>${window.TTTBookingFields?.metadata(item)||''}<div class="booking-detailed-only" data-stored-history>${historyHTML(item.history)}</div><div class="consultation-live" data-meeting-details><button class="btn-secondary" type="button" data-action="refresh-meeting">Load live meeting controls</button></div></div></details>`;
  }
  async function api(path,body){
    const response=await fetch('/api/consultations/'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(45000),headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();if(!response.ok)throw Error(data.message||'Unable to reach the meeting calendar.');return data;
  }
  function liveHTML(view){
    const c=view.contact||{};
    return `<h3>Latest meeting details</h3><dl class="booking-detailed-only"><div><dt>Name</dt><dd>${escape(c.name||'Not recorded')}</dd></div><div><dt>Email</dt><dd>${escape(c.email||'Not recorded')}</dd></div><div><dt>Phone</dt><dd>${escape(c.phone||'Not recorded')}</dd></div><div><dt>Company / business</dt><dd>${escape(c.company||'Not provided')}</dd></div><div><dt>Meeting time · Dubai, UAE</dt><dd>${escape(date(view.start))} – ${escape(date(view.end))}</dd></div><div><dt>Service</dt><dd>${escape(view.service||c.service||'Free Marketing Consultation')}</dd></div>${(c.answers||[]).map(a=>`<div><dt>${escape(a.question)}</dt><dd>${escape(a.answer||'Not provided')}</dd></div>`).join('')}${view.microsoftNotes?`<div class="consultation-full"><dt>Microsoft booking notes</dt><dd>${escape(view.microsoftNotes)}</dd></div>`:''}${view.cancellation?`<div class="consultation-full"><dt>Cancellation · ${escape(view.cancellation.state)}</dt><dd>${escape(view.cancellation.reason)}<br>${escape(date(view.cancellation.updatedAt))} · Dubai</dd></div>`:''}</dl>
    ${view.attendeeCount>1?`<p class="consultation-shared-notice">Shared meeting · ${escape(view.attendeeCount)} customers attached. Cancelling it will notify everyone.</p>`:''}
    ${view.permissionRequired?'<p>Cancellation requires the Microsoft Bookings.ReadWrite.All application permission and admin consent.</p>':''}
    ${['sending','uncertain'].includes(view.cancellation?.state)?'<p role="status">Cancellation is unconfirmed. Check Microsoft Bookings before trying again; this request will not be sent twice automatically.</p>':''}
    ${view.changePending?'<p role="status">A previous change is awaiting verification. Refresh these details to check Microsoft’s response.</p>':''}
    ${view.supportedService===false?'<p>This service can be viewed, joined and cancelled here. Edit its details or schedule in Microsoft Bookings.</p>':''}
    <div class="consultation-meeting-actions">${view.joinUrl&&view.state==='confirmed'&&!['sending','uncertain','cancelled'].includes(view.cancellation?.state)?`<a class="btn-primary" data-join-meeting href="${escape(view.joinUrl)}" target="_blank" rel="noopener noreferrer">Join meeting</a>${view.brandedUrl?'<button class="btn-secondary" data-action="copy-link" type="button">Copy meeting link</button><button class="btn-secondary" data-action="copy-invitation" type="button">Copy invitation</button>':''}`:view.state==='confirmed'?'<span>No active meeting link is available yet.</span>':''}<button class="btn-secondary" data-action="refresh-meeting" type="button">Refresh meeting details</button>${view.canEdit?'<button class="btn-secondary" data-action="edit-meeting" type="button">Edit details</button>':''}${view.canReschedule?'<button class="btn-secondary" data-action="reschedule-meeting" type="button">Reschedule</button>':''}${view.canCancel?'<button class="btn-secondary consultation-cancel-link" data-action="cancel-meeting" type="button">Cancel meeting</button>':''}</div><p class="meeting-copy-status" role="status"></p><div class="booking-detailed-only">${historyHTML(view.history)}</div>${window.TTTBookingFields?.workflow(view)||''}${c.originalSubmission?`<details class="meeting-original booking-detailed-only"><summary>Original website submission</summary><p>${escape(c.originalSubmission.name)} · ${escape(c.originalSubmission.email)} · ${escape(c.originalSubmission.phone)}</p><p>${escape(c.originalSubmission.company)}<br>${escape(c.originalSubmission.notes)}</p>${(c.originalSubmission.answers||[]).map(a=>`<p>${escape(a.question)}: ${escape(a.answer)}</p>`).join('')}</details>`:''}`;
  }
  async function loadMeeting(card){
    if(card.querySelector('[data-booking-workflow][data-dirty="true"]')){status.textContent='Save your review or discard unsaved changes before loading fresh details.';return;}
    const target=card.querySelector('[data-meeting-details]'),id=card.dataset.reference;
    target.setAttribute('aria-busy','true');
    try{const view=await api(id);if(!card.isConnected)return;meetingViews.set(id,view);card.querySelector('[data-stored-history]')?.remove();target.innerHTML=liveHTML(view);card.querySelector('.consultation-state').textContent=states[view.state]||view.state;card.querySelector('.consultation-when').innerHTML=escape(date(view.start))+'<small>Dubai, UAE</small>';}
    catch(error){target.replaceChildren();const message=document.createElement('p');message.setAttribute('role','alert');message.textContent=error.message;const retry=document.createElement('button');retry.type='button';retry.className='btn-secondary';retry.dataset.action='refresh-meeting';retry.textContent='Retry meeting details';target.append(message,retry);}
    finally{target.setAttribute('aria-busy','false');}
  }
  list.addEventListener('toggle',event=>{const card=event.target;if(card.matches('.consultation-card')&&card.open&&viewMode!=='detailed'&&!meetingViews.has(card.dataset.reference))loadMeeting(card);},true);
  list.addEventListener('click',event=>{
    const action=event.target.closest('[data-action]');if(!action)return;const card=action.closest('.consultation-card');
    if(action.dataset.action==='discard-review'){const form=action.closest('[data-booking-workflow]');if(form)delete form.dataset.dirty;loadMeeting(card);return;}
    if(action.dataset.action==='refresh-meeting'){loadMeeting(card);return;}
    const view=meetingViews.get(card.dataset.reference);
    if(['copy-link','copy-invitation'].includes(action.dataset.action)){
      const value=action.dataset.action==='copy-link'?view?.brandedUrl:view?.invitation;if(!value)return;
      const copied=card.querySelector('.meeting-copy-status');navigator.clipboard?.writeText(value).then(()=>{copied.textContent='Copied. Ready to paste.';}).catch(()=>fallbackCopy());
      function fallbackCopy(){const field=document.createElement('textarea');field.className='meeting-copy-fallback';field.readOnly=true;field.value=value;field.setAttribute('aria-label','Meeting information to copy');copied.replaceChildren(field);field.focus();field.select();}
      if(!navigator.clipboard)fallbackCopy();return;
    }
    if(['edit-meeting','reschedule-meeting'].includes(action.dataset.action)){window.TTTMeetingEditor?.open({mode:action.dataset.action==='edit-meeting'?'edit':'reschedule',view});return;}
    selectedMeeting=view;if(!selectedMeeting?.canCancel)return;
    cancelForm.reset();cancelError.textContent='';
    document.getElementById('cancelConsultationSummary').textContent=(selectedMeeting.contact?.name||'Consultation')+' · '+date(selectedMeeting.start)+' · Dubai, UAE';
    const shared=selectedMeeting.attendeeCount>1;document.getElementById('cancelSharedWarning').hidden=!shared;sharedConfirm.required=shared;
    submitCancel.disabled=false;submitCancel.textContent='Cancel meeting and notify';dialog.showModal();reason.focus();
  });
  keepMeeting.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(cancelling)event.preventDefault();});
  cancelForm.addEventListener('submit',async event=>{
    event.preventDefault();if(cancelling||!selectedMeeting||!cancelForm.reportValidity())return;
    cancelling=true;submitCancel.disabled=true;keepMeeting.disabled=true;reason.disabled=true;sharedConfirm.disabled=true;submitCancel.textContent='Cancelling meeting…';cancelError.textContent='';
    const id=selectedMeeting.reference;
    try{
      const result=await api(id+'/cancel',{reason:reason.value,version:selectedMeeting.version,confirm:true,confirmShared:sharedConfirm.checked});
      dialog.close();const card=list.querySelector(`[data-reference="${id}"]`);
      if(result.state==='cancelled'){status.textContent='Meeting cancelled. Microsoft accepted the cancellation and notification reason.';if(card){card.querySelector('.consultation-state').textContent='Cancelled';card.querySelector('.consultation-state').className='consultation-state state-cancelled';}if(card)await loadMeeting(card);try{const counts=await fetch('/api/consultations?filter=upcoming',{credentials:'same-origin',cache:'no-store'});if(counts.ok){const data=await counts.json();document.getElementById('dash-consultations').textContent=data.upcoming;document.getElementById('consultationsCount').textContent=data.upcoming;}}catch{}}
      else{status.textContent=result.message||'Cancellation is unconfirmed. Check Microsoft Bookings before trying again.';if(card)await loadMeeting(card);}
    }catch(error){cancelError.textContent=['TimeoutError','AbortError','TypeError'].includes(error.name)?'We could not confirm the cancellation. Close this dialog and refresh meeting details before trying again.':error.message;submitCancel.textContent='Cancel meeting and notify';}
    finally{cancelling=false;submitCancel.disabled=false;keepMeeting.disabled=false;reason.disabled=false;sharedConfirm.disabled=false;}
  });
  async function refresh(append = false) {
    if(list.querySelector('[data-booking-workflow][data-dirty="true"]')){status.textContent='Save your review before refreshing. Your unsaved notes are still here.';return;}
    const keepCount=append?0:Math.min(250,list.querySelectorAll('.consultation-card').length);
    const expanded=append?[]:[...list.querySelectorAll('.consultation-card[open]')].map(c=>c.dataset.reference);
    controller?.abort(); controller = new AbortController(); const current = ++generation;
    list.setAttribute('aria-busy', 'true'); more.disabled = true;
    status.textContent = 'Loading consultation requests…';
    const params=query();params.set('offset',String(append?nextOffset||0:0));
    try {
      const response = await fetch('/api/consultations?' + params, {credentials:'same-origin', cache:'no-store', signal:controller.signal});
      if (!response.ok) throw Error(response.status === 401 ? 'Your session has expired. Sign in again to view consultations.' : 'Unable to load consultations. Please refresh.');
      const data = await response.json(); if (current !== generation) return;
      while(!append&&data.available&&data.nextOffset!==null&&data.items.length<keepCount){const next=new URLSearchParams(params);next.set('offset',String(data.nextOffset));const extra=await fetch('/api/consultations?'+next,{credentials:'same-origin',cache:'no-store',signal:controller.signal});if(!extra.ok)throw Error('Unable to refresh the remaining bookings.');const page=await extra.json();data.items.push(...page.items);data.nextOffset=page.nextOffset;if(current!==generation)return;}
      if (!data.available) throw Error('Consultation storage is not configured for this preview.');
      if (!append) {list.innerHTML = '';meetingViews.clear();}
      list.insertAdjacentHTML('beforeend', data.items.map(card).join(''));
      for(const element of list.querySelectorAll('.consultation-card'))if(viewMode==='detailed'||expanded.includes(element.dataset.reference))element.open=true;
      if (!list.children.length) list.innerHTML = '<div class="consultation-empty">No consultation requests match this view. New website bookings will appear here.</div>';
      document.getElementById('dash-consultations').textContent = data.upcoming;
      document.getElementById('consultationsCount').textContent = data.upcoming;
      nextOffset = data.nextOffset; more.hidden = nextOffset === null;
      status.textContent = `${data.total} request${data.total === 1 ? '' : 's'} in this view.`;
      const sync=document.getElementById('meetingSyncStatus');if(sync)sync.textContent=(data.sync?.lastSuccess?'Last synced '+date(data.sync.lastSuccess)+' · Dubai.':'Calendar has not completed its first sync.')+(data.sync?.error?' Sync is temporarily unavailable; saved records are shown.':' Refreshes automatically while this view is open.');
    } catch (error) {
      if (current !== generation || error.name === 'AbortError') return;
      status.textContent = error.message; if (!append) list.replaceChildren(); more.hidden = true;
    } finally { if (current === generation) { list.setAttribute('aria-busy', 'false'); more.disabled = false; } }
  }
  list.addEventListener('input',event=>{const form=event.target.closest('[data-booking-workflow]');if(form)form.dataset.dirty='true';});
  list.addEventListener('change',event=>{const form=event.target.closest('[data-booking-workflow]');if(form)form.dataset.dirty='true';});
  list.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-booking-workflow]');if(!form)return;event.preventDefault();const button=form.querySelector('button[type="submit"]'),feedback=form.querySelector('[data-workflow-status]');button.disabled=true;feedback.textContent='Saving review…';
    const values=new FormData(form),reference=form.closest('.consultation-card').dataset.reference;
    const body={reference,version:values.get('version'),stage:values.get('stage'),attendance:values.get('attendance'),qualification:values.get('qualification'),internalNotes:values.get('internalNotes'),contractValueCents:values.get('contractValue')===''?null:Math.round(Number(values.get('contractValue'))*100),revenueCents:values.get('revenue')===''?null:Math.round(Number(values.get('revenue'))*100)};
    try{const response=await fetch('/api/advertising/workflow',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to save review.');feedback.textContent='Review saved. The booking and conversion were not changed.';form.elements.version.value=data.version;delete form.dataset.dirty;window.TTTAdvertising?.invalidate();}
    catch(error){feedback.textContent=error.message;}finally{button.disabled=false;}
  });
  document.getElementById('refreshConsultations').addEventListener('click', () => refresh());
  filter.addEventListener('change', () => refresh());
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => refresh(), 300); });
  for(const input of [stateFilter,since,until,sort])input?.addEventListener('change',()=>refresh());
  document.getElementById('exportConsultations')?.addEventListener('click',()=>{const params=query();location.href='/api/advertising/export?'+params;});
  more.addEventListener('click', () => refresh(true));
  document.getElementById('syncAdminMeetings')?.addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;try{const result=await api('sync',{});if(!result.ok)throw Error('Microsoft calendar sync is temporarily unavailable. Saved records are still available.');await refresh();}catch(e){document.getElementById('meetingSyncStatus').textContent=e.message;}finally{button.disabled=false;}});
  setInterval(()=>{if(!document.hidden&&list.getClientRects().length&&!dialog.open&&!window.TTTMeetingEditor?.isOpen())refresh();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&list.getClientRects().length&&!dialog.open&&!window.TTTMeetingEditor?.isOpen())refresh();});
  window.addEventListener('ttt:booking-confirmed',()=>{if(list.getClientRects().length)refresh();});
  window.TTTConsultations = {refresh};
})();
