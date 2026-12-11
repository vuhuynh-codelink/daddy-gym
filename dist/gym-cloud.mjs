import {projectUrl, publishableKey} from './gym-config.mjs';
const sdkUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';

export async function connectSupabase() {
  const {createClient} = await import(sdkUrl);
  return createClient(projectUrl,publishableKey,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
}

export async function loadGymProfiles(client) {
  const {data,error} = await client.from('gym_profiles')
    .select('user_id,shared_name').not('shared_name','is',null).order('shared_name',{ascending:false});
  if (error) throw error;
  return data.map(row=>({id:row.user_id,name:row.shared_name}));
}

export async function loadGymData(client,profileId) {
  const {data, error} = await client.rpc('gym_load_data',{profile_id:profileId});
  if (error) throw error;
  return data;
}

function changes(previous, next) {
  const previousById = new Map(previous.map(row => [row.id, row]));
  const nextIds = new Set(next.map(row => row.id));
  if (nextIds.size !== next.length) throw new Error('Bản ghi bị trùng mã.');
  return {
    upserts: next.filter(row => {
      const old = previousById.get(row.id);
      return old !== row && JSON.stringify(old) !== JSON.stringify(row);
    }),
    deleted: previous.filter(row => !nextIds.has(row.id)).map(row => row.id),
  };
}

export async function saveGymData(client, profileId, revision, previous, next) {
  const sets = changes(previous.workouts, next.workouts);
  const foods = changes(previous.foods, next.foods);
  const {data, error} = await client.rpc('gym_save_data', {
    profile_id: profileId,
    expected_revision: revision,
    new_settings: {goal:next.goal, targets:next.targets, days:next.days},
    set_upserts: sets.upserts,
    deleted_sets: sets.deleted,
    food_upserts: foods.upserts,
    deleted_foods: foods.deleted,
  });
  if (error) throw error;
  return data;
}

export const thumbnailSlots = {
  default:'Mặc định',
  chest:'Ngực',
  back:'Lưng',
  legs:'Chân',
};
export const thumbnailTypes = ['image/jpeg','image/png','image/webp'];
export const thumbnailLimit = 5 * 1024 * 1024;
const thumbnailBucket = 'gym-thumbnails';

export async function loadGymThumbnails(client,userId) {
  const bucket = client.storage.from(thumbnailBucket);
  const {data,error} = await bucket.list(userId,{limit:Object.keys(thumbnailSlots).length});
  if (error) throw error;
  const files = await Promise.all(data.filter(file=>Object.hasOwn(thumbnailSlots,file.name)).map(async file=>{
    const {data:blob,error:downloadError} = await bucket.download(userId+'/'+file.name,
      {cacheNonce:file.updated_at || file.id},{cache:'no-store'});
    if (downloadError) throw downloadError;
    return [file.name,blob];
  }));
  return Object.fromEntries(files);
}

export async function saveGymThumbnail(client,userId,slot,file) {
  const bucket = client.storage.from(thumbnailBucket);
  const path = userId+'/'+slot;
  if (!Object.hasOwn(thumbnailSlots,slot)) throw new Error('Vị trí ảnh không hợp lệ.');
  const {error} = file
    ? await bucket.upload(path,file,{upsert:true,contentType:file.type,cacheControl:'0'})
    : await bucket.remove([path]);
  if (error) throw error;
}
