// The site's pages, as the sidebar lists them (quick search uses the same list to jump anywhere).
import {
  House, LibraryBig, NotebookPen, ListChecks, Lightbulb, ListVideo, MapPin, Route, GraduationCap, Footprints, Brush, Shirt, Search, Star, Cloudy, Palette, Users, Images, Hourglass, HardDriveDownload, ChartColumn, KeyRound, Sparkles, Gamepad2, type LucideIcon,
} from 'lucide-react';

export interface NavItem { icon: LucideIcon; label: string; href: string; count?: number; }

export const SPACES: NavItem[] = [
  { icon: House,       label: 'Dashboard', href: '/dashboard' },
  { icon: LibraryBig,  label: 'Library',   href: '/library'   },
  { icon: NotebookPen, label: 'Journal',   href: '/journal'   },
  { icon: ListChecks,  label: 'Tasks',     href: '/tasks'     },
  { icon: Lightbulb,   label: 'Ideas',     href: '/ideas'     },
  { icon: ListVideo,   label: 'Queue',     href: '/queue'     },
  { icon: MapPin,      label: 'Places',    href: '/places'    },
  { icon: Route,       label: 'Routes',    href: '/routes'    },
  { icon: GraduationCap, label: 'Learn',   href: '/learn'     },
  { icon: Footprints,  label: 'On the Go', href: '/go'      },
  { icon: Brush,       label: 'Sketchbook', href: '/draw'    },
  { icon: Shirt,       label: 'Wardrobe',  href: '/wardrobe' },
];
export const TOOLS: NavItem[] = [
  { icon: Search,   label: 'Search',      href: '/search'  },
  { icon: Star,     label: 'Ratings',     href: '/ratings' },
  { icon: Cloudy,   label: 'Mood Bubble', href: '/mood'    },
  { icon: Gamepad2, label: 'Arcade',      href: '/games'   },
];
export const YOU: NavItem[] = [
  { icon: Palette,     label: 'Theme',    href: '/theme'          },
  { icon: Users,       label: 'Souls',    href: '/souls'          },
  { icon: Images,      label: 'Gallery',  href: '/gallery'        },
  { icon: Hourglass,   label: 'Time capsule', href: '/capsules'   },
  { icon: ChartColumn, label: 'Stats',    href: '/stats'          },
  { icon: HardDriveDownload, label: 'App & backup', href: '/settings' },
  { icon: KeyRound,    label: 'Password', href: '/reset-password' },
  { icon: Sparkles,    label: "What's new", href: '/updates'     },
];
