import { describe, expect, it } from 'vitest'
import { selectVerifiedNewPost } from '../src/main/services/comment-verifier'
import type { CandidatePost, PostBaselineSnapshot } from '../src/shared/types'

const baseline: PostBaselineSnapshot = {
  capturedAt: '2026-12-30T03:00:00.000Z',
  existingIds: ['111', '222'],
  existingUrls: ['https://facebook.com/reel/111', 'https://facebook.com/reel/222']
}

describe('selectVerifiedNewPost (strict anti-wrong-post guard)', () => {
  it('never picks an older post that existed in pre-publish baseline', () => {
    const candidates: CandidatePost[] = [
      {
        id: '111',
        url: 'https://www.facebook.com/reel/111',
        caption: 'My exact video caption #viral',
        ageMinutes: 1,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'My exact video caption #viral', new Set())
    expect(res.confident).toBe(false)
    expect(res.candidate).toBeUndefined()
  })

  it('never picks a post ID already bound to another queue item', () => {
    const candidates: CandidatePost[] = [
      {
        id: '333',
        url: 'https://www.facebook.com/reel/333',
        caption: 'My exact video caption #viral',
        ageMinutes: 1,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'My exact video caption #viral', new Set(['333']))
    expect(res.confident).toBe(false)
  })

  it('rejects stale posts outside freshness window', () => {
    const candidates: CandidatePost[] = [
      {
        id: '444',
        url: 'https://www.facebook.com/reel/444',
        caption: 'My exact video caption #viral',
        ageMinutes: 120,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'My exact video caption #viral', new Set(), 15)
    expect(res.confident).toBe(false)
  })

  it('rejects DOM scan candidates with mismatched caption', () => {
    const candidates: CandidatePost[] = [
      {
        id: '555',
        url: 'https://www.facebook.com/reel/555',
        caption: 'Cooking beef pho recipe from yesterday',
        ageMinutes: 2,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'Drama wedding secret story part 1', new Set())
    expect(res.confident).toBe(false)
  })

  it('accepts high-confidence GraphQL capture outside baseline', () => {
    const candidates: CandidatePost[] = [
      {
        id: '666',
        url: 'https://www.facebook.com/reel/666',
        caption: 'Drama wedding secret story part 1',
        source: 'graphql'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'Drama wedding secret story part 1', new Set())
    expect(res.confident).toBe(true)
    expect(res.candidate?.id).toBe('666')
  })

  it('refuses to guess when two fresh DOM candidates tie closely', () => {
    const candidates: CandidatePost[] = [
      {
        id: '777',
        url: 'https://www.facebook.com/reel/777',
        caption: 'Drama wedding secret story part 1 #viral',
        ageMinutes: 1,
        source: 'dom_scan'
      },
      {
        id: '888',
        url: 'https://www.facebook.com/reel/888',
        caption: 'Drama wedding secret story part 1 #viral',
        ageMinutes: 1,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'Drama wedding secret story part 1 #viral', new Set())
    expect(res.confident).toBe(false)
    expect(res.reason).toContain('nhiều bài mới')
  })

  it('accepts a unique fresh DOM candidate matching caption', () => {
    const candidates: CandidatePost[] = [
      {
        id: '111',
        url: 'https://www.facebook.com/reel/111',
        caption: 'Old video',
        ageMinutes: 30,
        source: 'dom_scan'
      },
      {
        id: '999',
        url: 'https://www.facebook.com/reel/999',
        caption: 'Drama wedding secret story part 1 #story',
        ageMinutes: 1,
        source: 'dom_scan'
      }
    ]
    const res = selectVerifiedNewPost(candidates, baseline, 'Drama wedding secret story part 1', new Set())
    expect(res.confident).toBe(true)
    expect(res.candidate?.id).toBe('999')
  })
})
