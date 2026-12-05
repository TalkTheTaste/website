import {graphTime} from './booking-time.mjs';

export async function bookingConflicts(graph,{start,end,staffMemberIds,exclude}) {
  const appointments=await graph.collection('/calendarView?'+new URLSearchParams({start,end}));
  return appointments.filter(a=>a.id!==exclude&&a.staffMemberIds?.some(id=>staffMemberIds.includes(id))&&
    graphTime(a.startDateTime||a.start)<Date.parse(end)&&graphTime(a.endDateTime||a.end)>Date.parse(start)).length;
}
