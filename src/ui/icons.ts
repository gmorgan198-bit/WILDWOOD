import type { IconName } from '../input/controls';

/** Line drawings on a 24 by 24 grid, drawn for this project. */
export const icons: Record<IconName, string> = {
  jump: 'M4 19c2-9 7-12 12-12M12 3l5 4-4 5',
  up: 'M12 20V5M6 11l6-6 6 6',
  down: 'M12 4v15M6 13l6 6 6-6',
  dive: 'M4 6c7 0 12 4 14 12M20 12l-2 7-6-4',
  climb: 'M8 21V3M16 21V3M8 7l8 3M8 13l8 3',
  letGo: 'M12 3v7M7 14c0-3 10-3 10 0M5 20l3-3M19 20l-3-3M12 21v-4',
  fold: 'M12 5v14M12 7c-3 1-5 4-5 10M12 7c3 1 5 4 5 10',
  glide: 'M12 6v13M12 8C8 7 4 9 2 14c4-1 7 0 10 3M12 8c4-1 8 1 10 6-4-1-7 0-10 3',
  crouch: 'M4 17c3-6 13-6 16 0M4 20h16M12 4v5M9 7l3 3 3-3',
  push: 'M4 12h12M11 7l5 5-5 5M20 5v14',
};
