import type { PublisherPlugin, PublishContext, PublishResult } from './types'
import { fanpagePlugin } from './fanpage-plugin'

/**
 * Phase 2 Plugin: Personal Profile Reels Publisher.
 * Shares the /reels/create/ workflow without switching actor to a Fanpage.
 */
export const profilePlugin: PublisherPlugin = {
  targetType: 'profile',

  async publish(ctx: PublishContext): Promise<PublishResult> {
    const res = await fanpagePlugin.publish({ ...ctx, fanpage: null })
    return {
      ...res,
      detectedTargetType: 'profile'
    }
  }
}
