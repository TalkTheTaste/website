import {redirectMeeting} from '../../lib/meeting-links.mjs';
export const onRequest=({request,env})=>redirectMeeting(request,env);
