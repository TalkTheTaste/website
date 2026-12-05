(() => {
 'use strict';
 const dialog=document.createElement('dialog');
 dialog.id='meetingEditorDialog';dialog.className='consultation-dialog meeting-editor';dialog.setAttribute('aria-labelledby','meetingEditorTitle');
 dialog.innerHTML=`<form id="meetingEditorForm">
  <h2 id="meetingEditorTitle">New meeting</h2><p id="meetingEditorDescription"></p>
  <fieldset data-editor-create>
   <div class="fg"><label for="meetingEditorType">Meeting type</label><select id="meetingEditorType"><option value="now">Meet now — quick meeting</option><option value="custom">Choose any date and time</option><option value="available">Available booking slots</option></select></div>
   <div class="fg-row"><div class="fg"><label for="meetingEditorMeetingTitle">Meeting title *</label><input id="meetingEditorMeetingTitle" maxlength="160" value="Meeting with TalkTheTaste" required></div><div class="fg"><label for="meetingEditorDuration">Duration</label><select id="meetingEditorDuration"><option value="15">15 minutes</option><option value="30" selected>30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option></select></div></div>
   <label class="meeting-authorize"><input type="checkbox" id="meetingEditorInvite"><span>Invite someone by email (optional)</span></label>
   <p id="meetingEditorInviteHelp">Create a meeting link to copy and share. No attendee invitation will be sent.</p>
  </fieldset>
  <fieldset data-editor-details>
   <div class="fg-row"><div class="fg"><label for="meetingEditorName" id="meetingEditorNameLabel">Name *</label><input id="meetingEditorName" maxlength="160" autocomplete="name"></div><div class="fg"><label for="meetingEditorEmail">Email *</label><input id="meetingEditorEmail" type="email" required maxlength="254" autocomplete="email"></div></div>
   <div class="fg"><label for="meetingEditorPhone" id="meetingEditorPhoneLabel">Phone / WhatsApp *</label><div class="ttt-phone" data-phone-field><select aria-label="Phone country" data-phone-country><option value="+971">UAE +971</option><option value="+974">Qatar +974</option><option value="+966">KSA +966</option><option value="+968">Oman +968</option><option value="+973">Bahrain +973</option><option value="+965">Kuwait +965</option><option value="other">Other</option></select><div class="ttt-phone-number"><label class="ttt-dial-code" data-phone-other hidden><span aria-hidden="true">+</span><input inputmode="numeric" type="text" maxlength="4" pattern="[1-9][0-9]{0,3}" aria-label="Country calling code" placeholder="Code" data-phone-code disabled></label><input id="meetingEditorPhone" type="tel" autocomplete="tel-national" inputmode="tel" maxlength="50" data-phone-number></div><span class="ttt-phone-preview" data-phone-preview aria-live="polite"></span></div></div>
   <div class="fg"><label for="meetingEditorCompany">Company / business (optional)</label><input id="meetingEditorCompany" maxlength="200" autocomplete="organization"></div><div id="meetingEditorQuestions"></div>
  </fieldset>
  <div class="fg" data-editor-notes><label for="meetingEditorNotes">Discussion topics / notes (optional)</label><textarea id="meetingEditorNotes" maxlength="2000" rows="3"></textarea></div>
  <fieldset data-editor-timing>
   <div class="fg" data-editor-schedule-mode><label for="meetingEditorScheduleMode">Choose a time</label><select id="meetingEditorScheduleMode"><option value="custom">Set any date and time</option><option value="available">Choose an available booking slot</option></select></div>
   <div class="fg-row"><div class="fg"><label for="meetingEditorDate">Date · Dubai, UAE *</label><input id="meetingEditorDate" type="date" required></div><div class="fg" data-editor-slot-field><label for="meetingEditorSlot">Available time · Dubai, UAE *</label><select id="meetingEditorSlot" required><option value="">Choose a date first</option></select></div><div class="fg" data-editor-custom-time><label for="meetingEditorCustomTime">Time · Dubai, UAE *</label><input id="meetingEditorCustomTime" type="time" step="60"></div></div>
  </fieldset>
  <p id="meetingEditorSlotStatus" role="status"></p>
  <label class="consultation-shared-warning" id="meetingEditorConflict" hidden><input type="checkbox" id="meetingEditorConflictConfirm"><span>I understand the host has another booking at this time and want to proceed.</span></label>
  <div class="fg" data-editor-reason hidden><label for="meetingEditorReason">Reason for rescheduling (optional)</label><textarea id="meetingEditorReason" rows="2" maxlength="1000"></textarea></div>
  <label class="meeting-authorize"><input type="checkbox" id="meetingEditorConfirm" required><span id="meetingEditorConfirmText"></span></label>
  <label class="consultation-shared-warning" id="meetingEditorShared" hidden><input type="checkbox" id="meetingEditorSharedConfirm"><span>I understand this change may affect all customers attached to the shared meeting.</span></label>
  <p id="meetingEditorError" role="alert"></p><div class="consultation-dialog-actions"><button type="button" class="btn-secondary" id="meetingEditorClose">Close</button><button type="submit" class="btn-primary" id="meetingEditorSubmit">Create meeting link</button></div>
 </form>
 <div id="meetingEditorResult" hidden tabindex="-1"><h2>Meeting ready.</h2><p id="meetingEditorResultStatus" role="status"></p><label for="meetingEditorInvitation">Ready-to-send invitation</label><textarea id="meetingEditorInvitation" readonly rows="11"></textarea><div class="consultation-dialog-actions"><button class="btn-secondary" type="button" id="meetingResultClose">Close</button><a class="btn-primary" id="meetingEditorJoin" target="_blank" rel="noopener noreferrer" hidden>Join meeting</a><button class="btn-secondary" type="button" id="meetingEditorCopyLink">Copy meeting link</button><button class="btn-secondary" type="button" id="meetingEditorCopy">Copy invitation</button></div></div>`;
 document.body.append(dialog);
 const $=selector=>dialog.querySelector(selector),form=$('#meetingEditorForm'),date=$('#meetingEditorDate'),slots=$('#meetingEditorSlot'),error=$('#meetingEditorError'),submit=$('#meetingEditorSubmit'),close=$('#meetingEditorClose');
 let mode='create',view=null,config=null,requestId=null,busy=false,generation=0,opening=0,resultLink='';
 const creation=()=>mode==='create',type=()=>$('#meetingEditorType').value;
 const custom=()=>creation()?type()==='custom':mode==='reschedule'&&$('#meetingEditorScheduleMode').value==='custom';
 const immediate=()=>creation()&&type()==='now';
 const localDate=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dubai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
 const time=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dubai',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(value));
 async function api(path,body){
  const response=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(90000),headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();if(!response.ok)throw Object.assign(Error(result.message||'The meeting calendar is temporarily unavailable.'),{code:result.code});return result;
 }
 function resetConflict(){const field=$('#meetingEditorConflictConfirm');field.checked=false;field.required=false;$('#meetingEditorConflict').hidden=true;}
 function optionalPhone(){const country=$('[data-phone-country]').value;const number=$('#meetingEditorPhone').value.trim();$('[data-phone-code]').required=country==='other'&&(!creation()||Boolean(number));}
 window.TTTForms?.initPhoneInputs(dialog);
 for(const field of ['[data-phone-country]','[data-phone-number]','[data-phone-code]'])$(field).addEventListener(field==='[data-phone-country]'?'change':'input',optionalPhone);
 function invitationMode(){
  const invited=$('#meetingEditorInvite').checked;
  $('[data-editor-details]').hidden=mode==='reschedule'||creation()&&!invited;$('[data-editor-details]').disabled=mode==='reschedule'||creation()&&!invited;
  $('#meetingEditorName').required=!creation();$('#meetingEditorPhone').required=!creation();
  $('#meetingEditorNameLabel').textContent=creation()?'Name (optional)':'Name *';$('#meetingEditorPhoneLabel').textContent=creation()?'Phone / WhatsApp (optional)':'Phone / WhatsApp *';
  $('#meetingEditorInviteHelp').textContent=invited?'Microsoft will send the attendee a meeting invitation. Phone, company and consultation questions are not required.':'Create a meeting link to copy and share. No attendee invitation will be sent.';
  $('#meetingEditorConfirmText').textContent=creation()?(invited?'I confirm creation and authorize the attendee invitation.':'I confirm creation of this meeting.'):view?.contact?.inviteAttendee===false?'I confirm this meeting change.':'I confirm this change and authorize Microsoft to notify the attendees.';
  submit.textContent=creation()?(invited?'Create meeting and invite':'Create meeting link'):mode==='edit'?'Save details and notify':'Reschedule and notify';optionalPhone();
 }
 async function loadSlots(){
  const token=++generation;slots.disabled=true;slots.replaceChildren(new Option('Loading available times…',''));$('#meetingEditorSlotStatus').textContent='Checking the live calendar…';
  try{
   const path=mode==='reschedule'?'/api/consultations/'+view.reference+'/availability?date='+date.value:'/api/consultations/create-availability?date='+date.value;
   const result=await api(path);if(token!==generation||!dialog.open)return;slots.replaceChildren(new Option(result.slots.length?'Choose a time':'No times available',''));
   for(const slot of result.slots)slots.append(new Option(time(slot.start)+' – '+time(slot.end),slot.token));
   $('#meetingEditorSlotStatus').textContent=result.slots.length?'Times are shown in Dubai, UAE (GMT+04:00).':creation()?'No booking slots on this date. Choose Meet now, choose any date and time, or try another date.':'No available slots. Set any date and time or choose another date.';
  }catch(e){if(token!==generation)return;slots.replaceChildren(new Option('Could not load times',''));$('#meetingEditorSlotStatus').textContent=e.message;}
  finally{if(token===generation)slots.disabled=false;}
 }
 async function timingMode(){
  ++generation;resetConflict();const own=custom(),hidden=immediate()||mode==='edit';
  $('[data-editor-timing]').hidden=hidden;$('[data-editor-timing]').disabled=hidden;
  $('[data-editor-schedule-mode]').hidden=mode!=='reschedule';$('#meetingEditorScheduleMode').disabled=mode!=='reschedule';
  $('[data-editor-slot-field]').hidden=own;slots.disabled=own||hidden;slots.required=!own&&!hidden;
  $('[data-editor-custom-time]').hidden=!own;$('#meetingEditorCustomTime').disabled=!own;$('#meetingEditorCustomTime').required=own;
  $('#meetingEditorDuration').disabled=!creation()||type()==='available';if(creation()&&type()==='available')$('#meetingEditorDuration').value=String(config.durationMinutes||30);
  date.min=localDate(own?Date.now():config.minimumStart);date.max=own?'':localDate(config.maximumStart);
  if(immediate()){$('#meetingEditorSlotStatus').textContent='Generate a Teams link to join now. No available booking slot or attendee details are needed.';return;}
  if(mode==='edit'){$('#meetingEditorSlotStatus').textContent='';return;}
  if(own){$('#meetingEditorSlotStatus').textContent=creation()?'Choose any future date and time in Dubai, including outside public booking hours.':'Choose any future time in Dubai. The existing duration and assigned staff stay the same.';return;}
  if(date.value<date.min||date.value>date.max)date.value=date.min;await loadSlots();
 }
 function questions(){
  const root=$('#meetingEditorQuestions');root.replaceChildren();if(mode!=='edit')return;
  for(const [index,q]of(config.questions||[]).entries()){
   const wrap=document.createElement('div');wrap.className='fg';const label=document.createElement('label'),id='meetingEditorQuestion'+index;label.htmlFor=id;label.textContent=q.label+(q.required?' *':'');
   const field=document.createElement(q.type==='radioButton'?'select':'input');field.id=id;field.dataset.editorQuestion=q.id;field.required=q.required;
   if(q.type==='radioButton'){field.append(new Option('Select an option',''));for(const option of q.options)field.append(new Option(option,option));}else field.maxLength=1000;
   field.value=(view?.contact?.answers||[]).find(a=>a.id===q.id||a.question===q.label)?.answer||'';wrap.append(label,field);root.append(wrap);
  }
 }
 function fillPhone(value){
  const parsed=window.TTTForms?.splitPhone(value),country=$('[data-phone-country]'),number=$('#meetingEditorPhone');
  if(!parsed){number.value=value||'';number.dispatchEvent(new Event('input'));return;}
  const prefix='+'+parsed.code;country.value=[...country.options].some(o=>o.value===prefix)?prefix:'other';$('[data-phone-code]').value=parsed.code;number.value=parsed.number;country.dispatchEvent(new Event('change'));number.dispatchEvent(new Event('input'));
 }
 async function open(options={}){
  const ticket=++opening;mode=options.mode||'create';view=options.view||null;config=null;resultLink='';requestId=crypto.randomUUID();form.reset();error.textContent='';form.hidden=false;$('#meetingEditorResult').hidden=true;submit.disabled=true;
  $('#meetingEditorType').value='now';$('#meetingEditorScheduleMode').value='custom';resetConflict();
  $('[data-editor-create]').hidden=!creation();$('[data-editor-create]').disabled=!creation();$('[data-editor-reason]').hidden=mode!=='reschedule';$('[data-editor-notes]').hidden=mode==='reschedule';
  $('#meetingEditorTitle').textContent={create:'New meeting',edit:'Edit meeting details',reschedule:'Reschedule meeting'}[mode];
  $('#meetingEditorDescription').textContent=creation()?'Create a Teams link to share, or invite someone by email. All times are shown in Dubai, UAE.':(view?.contact?.name||'Meeting')+' · Changes are saved to Microsoft Bookings.';
  const shared=!creation()&&view?.attendeeCount>1;$('#meetingEditorShared').hidden=!shared;$('#meetingEditorSharedConfirm').required=shared;
  $('#meetingEditorName').value=view?.contact?.name||'';$('#meetingEditorEmail').value=view?.contact?.email||'';$('#meetingEditorCompany').value=view?.contact?.company||'';$('#meetingEditorNotes').value=view?.contact?.notes||'';fillPhone(view?.contact?.phone||'');invitationMode();
  dialog.showModal();
  try{
   const result=await api('/api/booking/config');if(ticket!==opening||!dialog.open)return;config=result;questions();
   date.value=localDate(view?.start&&Date.parse(view.start)>Date.now()?view.start:config.minimumStart);
   $('#meetingEditorCustomTime').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(view?.start||config.minimumStart));await timingMode();submit.disabled=false;
  }catch(e){if(ticket===opening)error.textContent=e.message;}
 }
 $('#meetingEditorType').addEventListener('change',()=>{if(config)timingMode();});$('#meetingEditorInvite').addEventListener('change',invitationMode);
 $('#meetingEditorScheduleMode').addEventListener('change',()=>{if(config)timingMode();});
 date.addEventListener('change',()=>{resetConflict();if(date.value&&!custom()&&!immediate())loadSlots();});$('#meetingEditorCustomTime').addEventListener('input',resetConflict);$('#meetingEditorDuration').addEventListener('change',resetConflict);
 for(const id of ['meetingEditorClose','meetingResultClose'])$('#'+id).addEventListener('click',()=>dialog.close());dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!config||!form.reportValidity())return;
  const wantsContact=mode==='edit'||creation()&&$('#meetingEditorInvite').checked;
  const phone=wantsContact&&$('#meetingEditorPhone').value.trim()?window.TTTForms.phoneValue($('#meetingEditorPhone')):'';
  if(wantsContact&&$('#meetingEditorPhone').value.trim()&&!phone){error.textContent='Enter a valid phone number, including its country code, or leave it blank.';return;}
  const body={requestId,version:view?.version,confirm:$('#meetingEditorConfirm').checked,confirmShared:$('#meetingEditorSharedConfirm').checked,timeZone:'Asia/Dubai',slotToken:slots.value,name:$('#meetingEditorName').value,email:$('#meetingEditorEmail').value,phone,company:$('#meetingEditorCompany').value,notes:$('#meetingEditorNotes').value,reason:$('#meetingEditorReason').value,answers:Object.fromEntries([...dialog.querySelectorAll('[data-editor-question]')].map(field=>[field.dataset.editorQuestion,field.value])),confirmConflict:$('#meetingEditorConflictConfirm').checked};
  if(creation())Object.assign(body,{meetingMode:type(),title:$('#meetingEditorMeetingTitle').value,durationMinutes:Number($('#meetingEditorDuration').value),inviteAttendee:$('#meetingEditorInvite').checked});
  if(custom())Object.assign(body,{scheduleMode:'custom',customDate:date.value,customTime:$('#meetingEditorCustomTime').value});
  busy=true;error.textContent='';const label=submit.textContent,disabledStates=[...form.elements].map(field=>[field,field.disabled]);for(const [field]of disabledStates)field.disabled=true;submit.textContent='Saving to Microsoft…';
  try{
   const path=creation()?'/api/consultations/create':'/api/consultations/'+view.reference+'/'+(mode==='edit'?'edit':'reschedule'),result=await api(path,body);
   if(result.state!=='confirmed'){error.textContent=(result.message||'Confirmation needs checking. Refresh this meeting before trying again.')+(result.reference?' Reference: '+result.reference:'');return;}
   const updated=result.meeting;resultLink=updated?.brandedUrl||'';form.hidden=true;$('#meetingEditorResult').hidden=false;
   $('#meetingEditorInvitation').value=updated?.invitation||'The meeting was saved. Refresh its details to copy the invitation once Microsoft has provided a join link.';
   $('#meetingEditorCopy').disabled=!updated?.invitation;$('#meetingEditorCopyLink').disabled=!resultLink;
   $('#meetingEditorJoin').hidden=!updated?.joinUrl;if(updated?.joinUrl)$('#meetingEditorJoin').href=updated.joinUrl;else $('#meetingEditorJoin').removeAttribute('href');
   $('#meetingEditorResultStatus').textContent=creation()?body.inviteAttendee?'Microsoft confirmed the meeting with the attendee invitation enabled.':'Microsoft confirmed the meeting. No attendee invitation was requested.':'Microsoft confirmed the update.';
   $('#meetingEditorResult').focus();window.TTTConsultations?.refresh();
  }catch(e){error.textContent=e.name==='TimeoutError'?'The update is unconfirmed. Close this dialog and refresh the calendar before trying again.':e.message;if(e.code==='schedule_conflict'){$('#meetingEditorConflict').hidden=false;$('#meetingEditorConflictConfirm').required=true;$('#meetingEditorConflictConfirm').focus();}}
  finally{busy=false;for(const [field,disabled]of disabledStates)field.disabled=disabled;submit.textContent=label;}
 });
 async function copy(value){try{await navigator.clipboard.writeText(value);$('#meetingEditorResultStatus').textContent='Copied. Ready to paste into WhatsApp, email or a message.';}catch{const field=$('#meetingEditorInvitation');field.value=value;field.focus();field.select();$('#meetingEditorResultStatus').textContent='Select and copy the text above.';}}
 $('#meetingEditorCopy').addEventListener('click',()=>copy($('#meetingEditorInvitation').value));$('#meetingEditorCopyLink').addEventListener('click',()=>copy(resultLink));
 document.getElementById('newAdminMeeting')?.addEventListener('click',()=>open({mode:'create'}));window.TTTMeetingEditor={open,isOpen:()=>dialog.open};
})();
