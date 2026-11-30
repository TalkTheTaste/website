export default {
 async scheduled(_event,env,ctx){ctx.waitUntil((async()=>{
  if(!env.BOOKING_SYNC_SECRET)throw Error('Booking sync secret is missing');
  const response=await fetch('https://talkthetaste.com/api/internal/booking-sync',{method:'POST',headers:{Authorization:'Bearer '+env.BOOKING_SYNC_SECRET},signal:AbortSignal.timeout(110000),redirect:'manual'});
  if(!response.ok)throw Error('Booking synchronization returned HTTP '+response.status);
 })());},
 async fetch(){return new Response('Not found',{status:404});}
};
