import type { NavSlug } from './nav';

/** The pictures a search result can have (components/search-icons.ts draws them). */
export type IconName =
  | 'course' | 'folder' | 'photo' | 'audio' | 'pdf' | 'doc' | 'note' | 'exam' | 'topic' | 'lecture' | 'class' | 'card' | 'quiz' | 'mistake' | 'session' | 'review'
  | `link-${'youtube' | 'video' | 'download' | 'document' | 'chat' | 'site'}` | `page-${NavSlug}`
  | 'timer' | 'alarm' | 'quiet' | 'language' | 'theme' | 'school' | 'person' | 'signIn' | 'lock' | 'bell' | 'sound' | 'widget' | 'mail' | 'download' | 'backup' | 'storage' | 'trash';
