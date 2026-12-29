// 偏谐响应的技能表命中名匹配：技能行名可能带「响应·…」，配置里存的是完整响应名。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { isResponseHit, responseKeywordOf } from '$knowledge/rules/responses'

describe('responseKeywordOf：响应名去「响应」得技能行关键字', () => {
    it('三类偏谐响应都取前缀', () => {
        assert.equal(responseKeywordOf('震谐响应'), '震谐')
        assert.equal(responseKeywordOf('骇破响应'), '骇破')
        assert.equal(responseKeywordOf('恒谐响应'), '恒谐')
    })
})

describe('isResponseHit：技能行属于哪个响应', () => {
    it('命中名带「XX响应·…」时按配置响应名匹配', () => {
        assert.equal(isResponseHit('恒谐响应·裁妄作蕊伤害', '恒谐响应'), true)
        assert.equal(isResponseHit('震谐响应·粒子射流伤害', '震谐响应'), true)
    })

    it('不同响应不互相误匹配', () => {
        assert.equal(isResponseHit('震谐响应·粒子射流伤害', '恒谐响应'), false)
        assert.equal(isResponseHit('骇破响应·终结伤害', '恒谐响应'), false)
    })

    it('行名不带「响应」二字也能命中', () => {
        assert.equal(isResponseHit('恒谐·偏移伤害', '恒谐响应'), true)
    })
})
