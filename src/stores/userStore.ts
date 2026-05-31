import { create } from 'zustand';
import type { LoginProfile } from '../types';

interface UserState {
  loggedIn: boolean;
  profile: LoginProfile | null;
  setLogin: (profile: LoginProfile | null) => void;
}

export const useUserStore = create<UserState>((set) => ({
  loggedIn: false,
  profile: null,
  setLogin: (profile) => set({ loggedIn: !!profile, profile }),
}));
