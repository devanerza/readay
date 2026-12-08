import { supabase } from './supabase';

export type Profile = {
  user_id: string;
  display_name: string;
  genre_weights: Record<string, number>;
  yearly_goal: number;
  format_preference: string;
  avatar_url?: string;
};

export type OnboardingData = {
  display_name: string;
  genre_weights: Record<string, number>;
  yearly_goal: number;
  format_preference: string;
};

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

export async function uploadAvatar(
  userId: string,
  uri: string
): Promise<string | null> {
  try {
    const blob = await fetch(uri).then((r) => r.blob());
    const path = `avatars/${userId}/${Date.now()}.jpg`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
    if (uploadError) return null;

    const publicUrl = supabase.storage.from('avatars').getPublicUrl(path).data
      .publicUrl;
    if (!publicUrl) return null;

    const { error: updateError } = await supabase
      .from('profiles')
      .upsert({ user_id: userId, avatar_url: publicUrl }, { onConflict: 'user_id' });
    if (updateError) return null;

    return publicUrl;
  } catch {
    return null;
  }
}

export async function getAvatarUrl(userId: string): Promise<string | null> {
  const profile = await getProfile(userId);
  return profile?.avatar_url ?? null;
}
