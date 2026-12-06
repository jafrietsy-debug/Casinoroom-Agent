import type { PlatformItem } from '../types';

export const CENTRAL_PLATFORM_CONFIG: PlatformItem[] = [
  {
    id: 'ultra-panda',
    name: 'Ultra Panda',
    description:
      'High-energy arcade fish tables, golden bamboo slots, and bonus challenges built for seamless play.',
    logoKey: 'ultra-panda',
    logoUrl: '/assets/aistudio/Ultra_Panda_Gaming_Logo__1__88f8f338.png',
    webUrl: 'https://www.ultrapanda.mobi/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'gold',
    sortOrder: 1,
  },
  {
    id: 'vblink',
    name: 'Vblink',
    description:
      'Vibrant neon sweepstakes lobby featuring lightning-fast arcade shooters, jackpots, and mobile play.',
    logoKey: 'vblink',
    logoUrl: '/assets/aistudio/Vblink_Casino_Mascot_Logo_46d6b82b.png',
    webUrl: 'https://www.vblink777.club/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'purple',
    sortOrder: 2,
  },
  {
    id: 'game-vault',
    name: 'Game Vault',
    description:
      'Vault-grade collection of timeless table classics, diamond reels, and high-roller arcade rooms.',
    logoKey: 'game-vault',
    logoUrl: '/assets/aistudio/Neon_GAME_VAULT_Casino_Emblem_5655375a.png',
    webUrl: 'https://gamevault999.com/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'blue',
    sortOrder: 3,
  },
  {
    id: 'juwa',
    name: 'Juwa',
    description:
      'Fabulous neon entertainment suite delivering smooth multi-room arcade action and regular releases.',
    logoKey: 'juwa',
    logoUrl: '/assets/aistudio/Welcome_to_Fabulous_JUWA_Online_6a031f15.png',
    webUrl: 'https://juwa777.to/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'pink',
    sortOrder: 4,
  },
  {
    id: 'orion-star',
    name: 'Orion Stars',
    description:
      'Celestial cosmic arcade universe packed with star fishing arenas, prize wheels, and crisp HD visuals.',
    logoKey: 'orion-star',
    logoUrl: '/assets/aistudio/Orion_Stars_Cosmic_Casino_Banner_af12d027.png',
    webUrl: 'https://play.orionstars.vip/hot_play/orionstars777_pc/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'blue',
    sortOrder: 5,
  },
  {
    id: 'fire-kirin',
    name: 'Fire Kirin',
    description:
      'Legendary blazing dragon skill arcade and ocean hunter experience with multiplier jackpot events.',
    logoKey: 'fire-kirin',
    logoUrl: '/assets/aistudio/Neon_Fire_Kirin_Jackpot_Banner__1__3ace25bb.png',
    webUrl: 'https://play.firekirin.xyz/web_game/firekirin777_pc/index.html',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'crimson',
    sortOrder: 6,
  },
  {
    id: 'panda-master',
    name: 'Panda Master',
    description:
      'Golden temple arcade collection combining fortune slots, fish hunter tables, and smooth mobile controls.',
    logoKey: 'panda-master',
    logoUrl: '/assets/aistudio/Panda_Master__Golden_Temple_Fortune_d45ad8be.png',
    webUrl: 'https://pandamaster.vip:8888/',
    downloadUrl: '',
    availability: 'online',
    accentColor: 'emerald',
    sortOrder: 7,
  },
];

export const CENTRAL_PLATFORM_BY_ID: Record<string, PlatformItem> = Object.fromEntries(
  CENTRAL_PLATFORM_CONFIG.map((item) => [item.id, item]),
);
