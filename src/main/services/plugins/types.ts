import type {
  CandidatePost,
  ChromeProfile,
  FanpageRecord,
  PostBaselineSnapshot,
  QueueItem,
  TargetType
} from '../../../shared/types'
import type { ChromeManager, ManagedBrowserSession } from '../chrome-manager'

export interface PublishContext {
  profile: ChromeProfile
  fanpage: FanpageRecord | null
  item: QueueItem
  session: ManagedBrowserSession
  chromeManager: ChromeManager
  onStep: (message: string) => void
}

export interface PublishResult {
  ok: boolean
  scheduledOnMbs?: boolean
  checkpoint?: boolean
  baseline?: PostBaselineSnapshot
  publishStartedAtMs: number
  detectedTargetType?: TargetType
  detectedPageId?: string
  detectedPageName?: string
  directCandidate?: CandidatePost
  screenshotPath?: string
  error?: string
}

export interface PublisherPlugin {
  readonly targetType: TargetType
  publish(ctx: PublishContext): Promise<PublishResult>
}
