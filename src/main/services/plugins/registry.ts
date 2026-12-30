import type { TargetType } from '../../../shared/types'
import type { PublisherPlugin } from './types'
import { mbsPlugin } from './mbs-plugin'
import { fanpagePlugin } from './fanpage-plugin'
import { groupPlugin } from './group-plugin'
import { profilePlugin } from './profile-plugin'

const PLUGIN_MAP: Record<TargetType, PublisherPlugin> = {
  mbs: mbsPlugin,
  fanpage: fanpagePlugin,
  group: groupPlugin,
  profile: profilePlugin,
  // Unknown URLs (e.g. facebook.com/<slug>) default to fanpagePlugin which inspects DOM & auto-switches if it is a Page
  unknown: fanpagePlugin
}

export function getPublisherPlugin(targetType: TargetType): PublisherPlugin {
  return PLUGIN_MAP[targetType] || fanpagePlugin
}
