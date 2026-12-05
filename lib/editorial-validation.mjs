import {imageURL} from './journal-media.mjs';
export function validateEditorialPosts(posts,previous=[]){
 if(!Array.isArray(posts))throw Object.assign(new Error('Posts must be a list.'),{status:400});
 for(const p of posts){
  const old=previous.find(x=>x.id===p.id);
  if(p.thumbnail&&p.thumbnail!==old?.thumbnail&&!imageURL(p.thumbnail,{upload:true}))throw Object.assign(new Error('Thumbnail must be an uploaded image or a stable public HTTPS image URL.'),{status:400});
  if(p.thumbnailSource&&p.thumbnailSource!==old?.thumbnailSource&&!imageURL(p.thumbnailSource))throw Object.assign(new Error('Image source page must use HTTPS.'),{status:400});
 }
 return posts;
}
