import novaSkin from './nova-explorer.png?inline';
import novaAvatar from './nova-explorer-avatar.png?inline';
import forestSkin from './forest-guardian.png?inline';
import forestAvatar from './forest-guardian-avatar.png?inline';
import oceanSkin from './ocean-hero.png?inline';
import oceanAvatar from './ocean-hero-avatar.png?inline';
import emberSkin from './ember-knight.png?inline';
import emberAvatar from './ember-knight-avatar.png?inline';
import cosmicSkin from './cosmic-pilot.png?inline';
import cosmicAvatar from './cosmic-pilot-avatar.png?inline';
import cherrySkin from './cherry-spirit.png?inline';
import cherryAvatar from './cherry-spirit-avatar.png?inline';
import type { SkinModel } from '../../../shared/types';

export interface BuiltInSkin {
  id: string;
  nameKey: string;
  descriptionKey: string;
  categoryKey: string;
  model: SkinModel;
  imageDataUrl: string;
  avatarDataUrl: string;
  accent: string;
}

/** Original, offline-ready skins shipped with NovaCraft. */
export const BUILT_IN_SKINS: BuiltInSkin[] = [
  { id: 'nova-explorer', nameKey: 'skins.catalog.items.nova.name', descriptionKey: 'skins.catalog.items.nova.description', categoryKey: 'skins.catalog.categories.adventure', model: 'default', imageDataUrl: novaSkin, avatarDataUrl: novaAvatar, accent: '#38bdf8' },
  { id: 'forest-guardian', nameKey: 'skins.catalog.items.forest.name', descriptionKey: 'skins.catalog.items.forest.description', categoryKey: 'skins.catalog.categories.nature', model: 'default', imageDataUrl: forestSkin, avatarDataUrl: forestAvatar, accent: '#84cc16' },
  { id: 'ocean-hero', nameKey: 'skins.catalog.items.ocean.name', descriptionKey: 'skins.catalog.items.ocean.description', categoryKey: 'skins.catalog.categories.adventure', model: 'slim', imageDataUrl: oceanSkin, avatarDataUrl: oceanAvatar, accent: '#22d3ee' },
  { id: 'ember-knight', nameKey: 'skins.catalog.items.ember.name', descriptionKey: 'skins.catalog.items.ember.description', categoryKey: 'skins.catalog.categories.fantasy', model: 'default', imageDataUrl: emberSkin, avatarDataUrl: emberAvatar, accent: '#fb923c' },
  { id: 'cosmic-pilot', nameKey: 'skins.catalog.items.cosmic.name', descriptionKey: 'skins.catalog.items.cosmic.description', categoryKey: 'skins.catalog.categories.space', model: 'slim', imageDataUrl: cosmicSkin, avatarDataUrl: cosmicAvatar, accent: '#a78bfa' },
  { id: 'cherry-spirit', nameKey: 'skins.catalog.items.cherry.name', descriptionKey: 'skins.catalog.items.cherry.description', categoryKey: 'skins.catalog.categories.fantasy', model: 'slim', imageDataUrl: cherrySkin, avatarDataUrl: cherryAvatar, accent: '#f472b6' },
];
