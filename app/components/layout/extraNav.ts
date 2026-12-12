import type { LucideIcon } from 'lucide-react';

export interface ExtraNavLink {
  id: string;
  label: string;
  icon: LucideIcon;
  route: string;
}

/**
 * Owner-only sidebar links to sections that some deployments of this app add on top of the
 * gym screens. None in this build.
 */
export const EXTRA_NAV_LINKS: ExtraNavLink[] = [];
