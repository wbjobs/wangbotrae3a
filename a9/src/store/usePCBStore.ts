import { create } from 'zustand';
import type { PCBData, PCBStore, ParsedFile } from '../types';
import { generateSamplePCB } from '../parser/SamplePCB';

export const usePCBStore = create<PCBStore>((set) => ({
  pcbData: null,
  isLoading: false,
  error: null,
  files: [],

  setPCBData: (data: PCBData | null) => set({ pcbData: data }),

  setLoading: (loading: boolean) => set({ isLoading: loading }),

  setError: (error: string | null) => set({ error }),

  setFiles: (files: ParsedFile[]) => set({ files }),

  toggleLayerVisibility: (layerId: string) =>
    set((state) => {
      if (!state.pcbData) return state;
      return {
        pcbData: {
          ...state.pcbData,
          layers: state.pcbData.layers.map((layer) =>
            layer.id === layerId ? { ...layer, visible: !layer.visible } : layer,
          ),
        },
      };
    }),

  setLayerOpacity: (layerId: string, opacity: number) =>
    set((state) => {
      if (!state.pcbData) return state;
      return {
        pcbData: {
          ...state.pcbData,
          layers: state.pcbData.layers.map((layer) =>
            layer.id === layerId ? { ...layer, opacity } : layer,
          ),
        },
      };
    }),

  reset: () =>
    set({
      pcbData: null,
      isLoading: false,
      error: null,
      files: [],
    }),

  loadSample: () => {
    set({ pcbData: generateSamplePCB(), isLoading: false, error: null });
  },
}));
