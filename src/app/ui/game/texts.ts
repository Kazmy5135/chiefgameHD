import raw from '../../../../content/ui/scald_eaves.json' with { type: 'json' };
import { uiText } from './text.ts';

/** 沸雨檐城的全部界面文案。 */
export const TEXTS = uiText.parse(raw);
