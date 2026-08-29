// 此文件由 npm run sync:content 生成，请编辑 content/catalog.json。
module.exports = {
  "schemaVersion": 1,
  "contentVersion": 1,
  "publishedAt": "2026-08-28T00:00:00.000Z",
  "audioPolicy": {
    "source": "development-placeholder",
    "voice": "macOS system voice",
    "releaseAllowed": false
  },
  "scenes": [
    {
      "id": "coffee-shop",
      "title": "咖啡店",
      "subtitle": "点单不只会说 one coffee",
      "emoji": "☕️",
      "sort": 10,
      "status": "published",
      "lessons": [
        {
          "id": "coffee-natural-order",
          "sceneId": "coffee-shop",
          "title": "自然地点一杯咖啡",
          "story": "上班前走进街角咖啡店，你想把自己的偏好说清楚，又不想让点单变得复杂。",
          "role": "赶时间但很有礼貌的顾客",
          "goal": "完成一杯定制咖啡的点单",
          "difficulty": "A1",
          "durationMinutes": 6,
          "keyChunks": [
            "Could I get…?",
            "Could you make that…?",
            "That's everything."
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "coffee-order-01",
              "partnerLine": "Hi there. What can I get for you?",
              "target": "Could I get a medium latte, please?",
              "translation": "请给我一杯中杯拿铁，好吗？",
              "keyChunk": "Could I get…?",
              "usageNote": "点单时比 I want 更自然、礼貌。",
              "alternatives": [
                "Can I have a medium latte, please?"
              ],
              "audioNormal": "/assets/audio/coffee-order-01-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-01-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-order-02",
              "partnerLine": "Sure. What kind of milk would you like?",
              "target": "Could you make that with oat milk?",
              "translation": "可以帮我换成燕麦奶吗？",
              "keyChunk": "make that with",
              "usageNote": "that 指代刚刚点的饮品。",
              "alternatives": [
                "Oat milk, please."
              ],
              "audioNormal": "/assets/audio/coffee-order-02-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-02-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-order-03",
              "partnerLine": "Of course. Would you like anything extra?",
              "target": "And could I get an extra shot?",
              "translation": "另外可以加一份浓缩吗？",
              "keyChunk": "an extra shot",
              "usageNote": "shot 在咖啡店通常指一份浓缩咖啡。",
              "alternatives": [
                "Could you add an extra shot?"
              ],
              "audioNormal": "/assets/audio/coffee-order-03-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-03-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-order-04",
              "partnerLine": "Would you like something to eat?",
              "target": "That's everything, thanks.",
              "translation": "就这些，谢谢。",
              "keyChunk": "That's everything.",
              "usageNote": "表示点单结束，比 No 更完整。",
              "alternatives": [
                "That's all, thanks."
              ],
              "audioNormal": "/assets/audio/coffee-order-04-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-04-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-order-05",
              "partnerLine": "Is that for here or to go?",
              "target": "To go, please.",
              "translation": "打包带走，谢谢。",
              "keyChunk": "to go",
              "usageNote": "在北美常用 to go 表示外带。",
              "alternatives": [
                "For here, please."
              ],
              "audioNormal": "/assets/audio/coffee-order-05-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-05-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-order-06",
              "partnerLine": "Your total is six fifty.",
              "target": "Could I have the receipt too?",
              "translation": "也可以给我一张小票吗？",
              "keyChunk": "Could I have…?",
              "usageNote": "用于礼貌索取物品。",
              "alternatives": [
                "Can I get a receipt too?"
              ],
              "audioNormal": "/assets/audio/coffee-order-06-target.m4a",
              "audioSlow": "/assets/audio/coffee-order-06-target.m4a",
              "partnerAudio": "/assets/audio/coffee-order-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        },
        {
          "id": "coffee-fix-order",
          "sceneId": "coffee-shop",
          "title": "订单不对，礼貌说清楚",
          "story": "拿到咖啡后，你发现尺寸和冷热都不对，需要礼貌地请店员处理。",
          "role": "发现订单有误的顾客",
          "goal": "说明问题并确认修改方案",
          "difficulty": "A2",
          "durationMinutes": 6,
          "keyChunks": [
            "I think this might be…",
            "I ordered…, not…",
            "Thanks for sorting that out."
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "coffee-fix-01",
              "partnerLine": "Here's your latte.",
              "target": "I think this might be the wrong size.",
              "translation": "我想这杯的尺寸可能不对。",
              "keyChunk": "might be the wrong",
              "usageNote": "用 might be 缓和语气，不直接指责。",
              "alternatives": [
                "I think I ordered a different size."
              ],
              "audioNormal": "/assets/audio/coffee-fix-01-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-01-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-fix-02",
              "partnerLine": "I'm sorry about that. What did you order?",
              "target": "I ordered an iced latte, not a hot one.",
              "translation": "我点的是冰拿铁，不是热的。",
              "keyChunk": "I ordered…, not…",
              "usageNote": "清楚对比原订单和收到的东西。",
              "alternatives": [
                "It was supposed to be iced."
              ],
              "audioNormal": "/assets/audio/coffee-fix-02-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-02-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-fix-03",
              "partnerLine": "You're right. I can remake it.",
              "target": "Could you change it for me, please?",
              "translation": "可以帮我换一下吗？",
              "keyChunk": "change it for me",
              "usageNote": "适用于请求更换拿错或做错的物品。",
              "alternatives": [
                "Could you remake it, please?"
              ],
              "audioNormal": "/assets/audio/coffee-fix-03-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-03-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-fix-04",
              "partnerLine": "It'll take about five minutes.",
              "target": "No worries. I can wait.",
              "translation": "没关系，我可以等。",
              "keyChunk": "No worries.",
              "usageNote": "轻松地表示理解和接受。",
              "alternatives": [
                "That's okay. I can wait."
              ],
              "audioNormal": "/assets/audio/coffee-fix-04-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-04-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-fix-05",
              "partnerLine": "You wanted oat milk, right?",
              "target": "Yes, oat milk would be great.",
              "translation": "对，燕麦奶就很好。",
              "keyChunk": "would be great",
              "usageNote": "确认选项时自然且友好。",
              "alternatives": [
                "Yes, oat milk, please."
              ],
              "audioNormal": "/assets/audio/coffee-fix-05-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-05-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "coffee-fix-06",
              "partnerLine": "Here you go. Sorry again about the mix-up.",
              "target": "Thanks for sorting that out.",
              "translation": "谢谢你帮我处理好。",
              "keyChunk": "sort that out",
              "usageNote": "感谢对方解决了一个小问题。",
              "alternatives": [
                "Thanks for fixing it."
              ],
              "audioNormal": "/assets/audio/coffee-fix-06-target.m4a",
              "audioSlow": "/assets/audio/coffee-fix-06-target.m4a",
              "partnerAudio": "/assets/audio/coffee-fix-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        }
      ]
    },
    {
      "id": "first-meeting",
      "title": "初次见面",
      "subtitle": "从名字聊到真正的话题",
      "emoji": "👋",
      "sort": 20,
      "status": "published",
      "lessons": [
        {
          "id": "meeting-introduction",
          "sceneId": "first-meeting",
          "title": "第一次见面不尴尬",
          "story": "朋友的小型聚会上，你遇到一个从未见过的人，试着自然开启对话。",
          "role": "刚到聚会的新朋友",
          "goal": "完成介绍、提问和自然结束对话",
          "difficulty": "A1",
          "durationMinutes": 6,
          "keyChunks": [
            "I don't think we've met.",
            "How do you know…?",
            "It was great meeting you."
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "meeting-intro-01",
              "partnerLine": "Hi. I don't think I know you yet.",
              "target": "Hi, I'm Alex. I don't think we've met.",
              "translation": "你好，我叫 Alex。我们应该还没见过。",
              "keyChunk": "I don't think we've met.",
              "usageNote": "在聚会或工作场合自然地开启自我介绍。",
              "alternatives": [
                "Hi, I'm Alex. Nice to meet you."
              ],
              "audioNormal": "/assets/audio/meeting-intro-01-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-01-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-intro-02",
              "partnerLine": "I'm Jordan. Nice to meet you.",
              "target": "How do you know Maya?",
              "translation": "你是怎么认识 Maya 的？",
              "keyChunk": "How do you know…?",
              "usageNote": "有共同朋友时最容易接上的话题。",
              "alternatives": [
                "Are you a friend of Maya's?"
              ],
              "audioNormal": "/assets/audio/meeting-intro-02-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-02-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-intro-03",
              "partnerLine": "We used to work together. Is this your first time here?",
              "target": "Yeah. I've heard a lot about this place.",
              "translation": "对。我早就听说过这个地方。",
              "keyChunk": "I've heard a lot about…",
              "usageNote": "表示之前听别人介绍过某地或某人。",
              "alternatives": [
                "Yes. Maya talks about this place a lot."
              ],
              "audioNormal": "/assets/audio/meeting-intro-03-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-03-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-intro-04",
              "partnerLine": "Maya always picks good places.",
              "target": "So, what do you do?",
              "translation": "那你是做什么工作的？",
              "keyChunk": "What do you do?",
              "usageNote": "通常询问职业，不是问对方此刻在做什么。",
              "alternatives": [
                "What kind of work do you do?"
              ],
              "audioNormal": "/assets/audio/meeting-intro-04-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-04-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-intro-05",
              "partnerLine": "I'm a product designer at a small studio.",
              "target": "That sounds really interesting.",
              "translation": "听起来很有意思。",
              "keyChunk": "That sounds…",
              "usageNote": "自然回应对方刚分享的信息。",
              "alternatives": [
                "That sounds like a fun job."
              ],
              "audioNormal": "/assets/audio/meeting-intro-05-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-05-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-intro-06",
              "partnerLine": "I'm going to grab a drink. It was nice talking to you.",
              "target": "It was great meeting you.",
              "translation": "很高兴认识你。",
              "keyChunk": "It was great meeting you.",
              "usageNote": "用于自然结束第一次见面的谈话。",
              "alternatives": [
                "Nice meeting you too."
              ],
              "audioNormal": "/assets/audio/meeting-intro-06-target.m4a",
              "audioSlow": "/assets/audio/meeting-intro-06-target.m4a",
              "partnerAudio": "/assets/audio/meeting-intro-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        },
        {
          "id": "meeting-keep-talking",
          "sceneId": "first-meeting",
          "title": "把对话继续下去",
          "story": "你和新认识的人聊得不错，想通过追问找到共同兴趣。",
          "role": "愿意主动接话的聚会来宾",
          "goal": "通过开放问题延续对话",
          "difficulty": "A2",
          "durationMinutes": 7,
          "keyChunks": [
            "What brought you here?",
            "I've been meaning to…",
            "Do you have any recommendations?"
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "meeting-talk-01",
              "partnerLine": "I almost didn't make it tonight.",
              "target": "So, what brought you here?",
              "translation": "所以，是什么让你来这里的？",
              "keyChunk": "What brought you here?",
              "usageNote": "询问对方来某地或参加活动的原因。",
              "alternatives": [
                "How did you hear about this event?"
              ],
              "audioNormal": "/assets/audio/meeting-talk-01-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-01-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-talk-02",
              "partnerLine": "A friend invited me. I moved here recently.",
              "target": "How long have you been in the city?",
              "translation": "你来这座城市多久了？",
              "keyChunk": "How long have you been…?",
              "usageNote": "询问从过去持续到现在的一段时间。",
              "alternatives": [
                "When did you move here?"
              ],
              "audioNormal": "/assets/audio/meeting-talk-02-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-02-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-talk-03",
              "partnerLine": "Only three months. I'm still exploring.",
              "target": "What do you like to do outside of work?",
              "translation": "工作之外你喜欢做什么？",
              "keyChunk": "outside of work",
              "usageNote": "比直接问 hobby 更像自然聊天。",
              "alternatives": [
                "What do you do for fun?"
              ],
              "audioNormal": "/assets/audio/meeting-talk-03-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-03-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-talk-04",
              "partnerLine": "I've started taking pottery classes.",
              "target": "I've been meaning to try that.",
              "translation": "我一直想试试那个。",
              "keyChunk": "I've been meaning to…",
              "usageNote": "表示想做某事已有一段时间，但还没行动。",
              "alternatives": [
                "I've always wanted to try that."
              ],
              "audioNormal": "/assets/audio/meeting-talk-04-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-04-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-talk-05",
              "partnerLine": "It's a lot of fun, once you get used to it.",
              "target": "Do you have any recommendations?",
              "translation": "你有什么推荐吗？",
              "keyChunk": "any recommendations",
              "usageNote": "可询问课程、餐厅、电影等各种推荐。",
              "alternatives": [
                "Is there a place you'd recommend?"
              ],
              "audioNormal": "/assets/audio/meeting-talk-05-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-05-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "meeting-talk-06",
              "partnerLine": "There's a beginner class near the library.",
              "target": "Maybe I'll check it out this weekend.",
              "translation": "也许我这周末会去看看。",
              "keyChunk": "check it out",
              "usageNote": "表示去了解、体验或查看某事物。",
              "alternatives": [
                "I might give it a try this weekend."
              ],
              "audioNormal": "/assets/audio/meeting-talk-06-target.m4a",
              "audioSlow": "/assets/audio/meeting-talk-06-target.m4a",
              "partnerAudio": "/assets/audio/meeting-talk-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        }
      ]
    },
    {
      "id": "small-talk",
      "title": "日常闲聊",
      "subtitle": "让 small talk 不再只剩 fine",
      "emoji": "💬",
      "sort": 30,
      "status": "published",
      "lessons": [
        {
          "id": "smalltalk-weekend",
          "sceneId": "small-talk",
          "title": "聊聊刚过去的周末",
          "story": "周一早上碰到同事，你们边等电梯边聊起周末。",
          "role": "准备开始新一周的同事",
          "goal": "分享一件周末小事并追问对方",
          "difficulty": "A1",
          "durationMinutes": 6,
          "keyChunks": [
            "How was your weekend?",
            "I mostly took it easy.",
            "What did you get up to?"
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "weekend-01",
              "partnerLine": "Morning! How's it going?",
              "target": "Pretty good. How was your weekend?",
              "translation": "挺好的。你周末过得怎么样？",
              "keyChunk": "How was your weekend?",
              "usageNote": "周一最常见的闲聊开场之一。",
              "alternatives": [
                "Did you have a good weekend?"
              ],
              "audioNormal": "/assets/audio/weekend-01-target.m4a",
              "audioSlow": "/assets/audio/weekend-01-target.m4a",
              "partnerAudio": "/assets/audio/weekend-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weekend-02",
              "partnerLine": "It was busy, but fun. What about yours?",
              "target": "I mostly took it easy.",
              "translation": "我基本上就是放松了一下。",
              "keyChunk": "take it easy",
              "usageNote": "表示休息、没有安排太多事情。",
              "alternatives": [
                "I had a pretty quiet weekend."
              ],
              "audioNormal": "/assets/audio/weekend-02-target.m4a",
              "audioSlow": "/assets/audio/weekend-02-target.m4a",
              "partnerAudio": "/assets/audio/weekend-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weekend-03",
              "partnerLine": "That sounds nice. Did you go anywhere?",
              "target": "I finally tried that new restaurant downtown.",
              "translation": "我终于去了市中心那家新餐厅。",
              "keyChunk": "I finally tried…",
              "usageNote": "表示想做了一段时间后终于做了。",
              "alternatives": [
                "I went to that new place downtown."
              ],
              "audioNormal": "/assets/audio/weekend-03-target.m4a",
              "audioSlow": "/assets/audio/weekend-03-target.m4a",
              "partnerAudio": "/assets/audio/weekend-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weekend-04",
              "partnerLine": "Oh, how was it?",
              "target": "The food was great, but the wait was long.",
              "translation": "菜很好吃，不过等得有点久。",
              "keyChunk": "…, but…",
              "usageNote": "用一个优点和一个缺点让回答更具体。",
              "alternatives": [
                "I liked the food, but it was really busy."
              ],
              "audioNormal": "/assets/audio/weekend-04-target.m4a",
              "audioSlow": "/assets/audio/weekend-04-target.m4a",
              "partnerAudio": "/assets/audio/weekend-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weekend-05",
              "partnerLine": "I've been curious about that place.",
              "target": "What did you get up to?",
              "translation": "你周末都做什么了？",
              "keyChunk": "get up to",
              "usageNote": "口语中询问对方做了什么，语气轻松。",
              "alternatives": [
                "What did you do this weekend?"
              ],
              "audioNormal": "/assets/audio/weekend-05-target.m4a",
              "audioSlow": "/assets/audio/weekend-05-target.m4a",
              "partnerAudio": "/assets/audio/weekend-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weekend-06",
              "partnerLine": "I went hiking with a couple of friends.",
              "target": "That sounds like a good time.",
              "translation": "听起来玩得很不错。",
              "keyChunk": "sounds like a good time",
              "usageNote": "积极回应对方分享的经历。",
              "alternatives": [
                "That sounds fun."
              ],
              "audioNormal": "/assets/audio/weekend-06-target.m4a",
              "audioSlow": "/assets/audio/weekend-06-target.m4a",
              "partnerAudio": "/assets/audio/weekend-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        },
        {
          "id": "smalltalk-weather",
          "sceneId": "small-talk",
          "title": "天气也能聊得自然",
          "story": "连续下了几天雨，午休时太阳终于出来了，你和同事聊起周末计划。",
          "role": "在茶水间遇到同事的人",
          "goal": "从天气自然过渡到周末计划",
          "difficulty": "A2",
          "durationMinutes": 6,
          "keyChunks": [
            "I wasn't expecting…",
            "At least…",
            "if it stays…"
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "weather-01",
              "partnerLine": "Look, the sun is finally out.",
              "target": "It finally stopped raining.",
              "translation": "雨终于停了。",
              "keyChunk": "finally stopped",
              "usageNote": "finally 表示等待了比较久。",
              "alternatives": [
                "The rain finally let up."
              ],
              "audioNormal": "/assets/audio/weather-01-target.m4a",
              "audioSlow": "/assets/audio/weather-01-target.m4a",
              "partnerAudio": "/assets/audio/weather-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weather-02",
              "partnerLine": "And it's actually warm outside.",
              "target": "I wasn't expecting it to be this warm.",
              "translation": "我没想到会这么暖和。",
              "keyChunk": "I wasn't expecting…",
              "usageNote": "表达现实和预期不同。",
              "alternatives": [
                "I didn't think it would be this warm."
              ],
              "audioNormal": "/assets/audio/weather-02-target.m4a",
              "audioSlow": "/assets/audio/weather-02-target.m4a",
              "partnerAudio": "/assets/audio/weather-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weather-03",
              "partnerLine": "The rain is supposed to come back tomorrow.",
              "target": "At least the weekend looks nice.",
              "translation": "至少周末看起来天气不错。",
              "keyChunk": "At least…",
              "usageNote": "在不理想的情况中指出积极的一面。",
              "alternatives": [
                "The weekend should be nice, at least."
              ],
              "audioNormal": "/assets/audio/weather-03-target.m4a",
              "audioSlow": "/assets/audio/weather-03-target.m4a",
              "partnerAudio": "/assets/audio/weather-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weather-04",
              "partnerLine": "Saturday should be sunny all day.",
              "target": "Perfect weather for a walk.",
              "translation": "正适合散步的天气。",
              "keyChunk": "Perfect … for…",
              "usageNote": "省略 It's 的自然口语表达。",
              "alternatives": [
                "It'll be perfect for a walk."
              ],
              "audioNormal": "/assets/audio/weather-04-target.m4a",
              "audioSlow": "/assets/audio/weather-04-target.m4a",
              "partnerAudio": "/assets/audio/weather-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weather-05",
              "partnerLine": "I hope I can spend some time outside.",
              "target": "Do you have any plans if it stays sunny?",
              "translation": "如果一直晴天，你有什么计划吗？",
              "keyChunk": "if it stays sunny",
              "usageNote": "用天气自然过渡到对方的计划。",
              "alternatives": [
                "Any plans for the sunny weather?"
              ],
              "audioNormal": "/assets/audio/weather-05-target.m4a",
              "audioSlow": "/assets/audio/weather-05-target.m4a",
              "partnerAudio": "/assets/audio/weather-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "weather-06",
              "partnerLine": "Maybe a picnic, if the forecast is right.",
              "target": "Let's hope the forecast is right.",
              "translation": "希望天气预报这次是准的。",
              "keyChunk": "Let's hope…",
              "usageNote": "和对方共同表达一个期待。",
              "alternatives": [
                "Hopefully the forecast is right."
              ],
              "audioNormal": "/assets/audio/weather-06-target.m4a",
              "audioSlow": "/assets/audio/weather-06-target.m4a",
              "partnerAudio": "/assets/audio/weather-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        }
      ]
    },
    {
      "id": "plans-invitations",
      "title": "计划与邀请",
      "subtitle": "邀请和拒绝都留有余地",
      "emoji": "📅",
      "sort": 40,
      "status": "published",
      "lessons": [
        {
          "id": "invitation-dinner",
          "sceneId": "plans-invitations",
          "title": "邀请同事一起吃饭",
          "story": "几位同事周六准备聚餐，你想邀请刚加入团队的新同事。",
          "role": "发出轻松邀请的同事",
          "goal": "询问时间、发出邀请并确认细节",
          "difficulty": "A1",
          "durationMinutes": 6,
          "keyChunks": [
            "Do you have any plans…?",
            "You're welcome to join us.",
            "I'll send you…"
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "invite-01",
              "partnerLine": "I'm glad this week is almost over.",
              "target": "Do you have any plans for Saturday?",
              "translation": "你周六有什么安排吗？",
              "keyChunk": "Do you have any plans…?",
              "usageNote": "在正式邀请前先了解对方是否有空。",
              "alternatives": [
                "Are you doing anything on Saturday?"
              ],
              "audioNormal": "/assets/audio/invite-01-target.m4a",
              "audioSlow": "/assets/audio/invite-01-target.m4a",
              "partnerAudio": "/assets/audio/invite-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "invite-02",
              "partnerLine": "Not really. Why?",
              "target": "A few of us are grabbing dinner.",
              "translation": "我们几个人准备一起吃晚饭。",
              "keyChunk": "grab dinner",
              "usageNote": "grab dinner 比 have dinner 更轻松随意。",
              "alternatives": [
                "Some of us are going out for dinner."
              ],
              "audioNormal": "/assets/audio/invite-02-target.m4a",
              "audioSlow": "/assets/audio/invite-02-target.m4a",
              "partnerAudio": "/assets/audio/invite-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "invite-03",
              "partnerLine": "That sounds fun.",
              "target": "You're welcome to join us.",
              "translation": "欢迎你一起来。",
              "keyChunk": "You're welcome to…",
              "usageNote": "表达对方可以加入，不制造压力。",
              "alternatives": [
                "You should come with us."
              ],
              "audioNormal": "/assets/audio/invite-03-target.m4a",
              "audioSlow": "/assets/audio/invite-03-target.m4a",
              "partnerAudio": "/assets/audio/invite-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "invite-04",
              "partnerLine": "Thanks! What time are you meeting?",
              "target": "We're meeting around seven.",
              "translation": "我们大约七点碰面。",
              "keyChunk": "around seven",
              "usageNote": "around 表示时间是大概的。",
              "alternatives": [
                "We're meeting at about seven."
              ],
              "audioNormal": "/assets/audio/invite-04-target.m4a",
              "audioSlow": "/assets/audio/invite-04-target.m4a",
              "partnerAudio": "/assets/audio/invite-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "invite-05",
              "partnerLine": "Where are you going?",
              "target": "I'll send you the address.",
              "translation": "我会把地址发给你。",
              "keyChunk": "I'll send you…",
              "usageNote": "说明稍后通过消息发送具体信息。",
              "alternatives": [
                "I'll text you the address."
              ],
              "audioNormal": "/assets/audio/invite-05-target.m4a",
              "audioSlow": "/assets/audio/invite-05-target.m4a",
              "partnerAudio": "/assets/audio/invite-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "invite-06",
              "partnerLine": "Perfect. I'll be there.",
              "target": "Great, see you then.",
              "translation": "太好了，到时候见。",
              "keyChunk": "See you then.",
              "usageNote": "确认约定并自然结束对话。",
              "alternatives": [
                "Great. See you on Saturday."
              ],
              "audioNormal": "/assets/audio/invite-06-target.m4a",
              "audioSlow": "/assets/audio/invite-06-target.m4a",
              "partnerAudio": "/assets/audio/invite-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        },
        {
          "id": "invitation-decline",
          "sceneId": "plans-invitations",
          "title": "婉拒邀请，再约时间",
          "story": "朋友邀请你参加周五的活动，但你已经有安排，希望改约下周。",
          "role": "想保持关系又确实没空的朋友",
          "goal": "感谢邀请、说明没空并提出替代时间",
          "difficulty": "A2",
          "durationMinutes": 7,
          "keyChunks": [
            "I'd love to, but…",
            "Could we… instead?",
            "Let's check in…"
          ],
          "status": "published",
          "contentVersion": 1,
          "sentences": [
            {
              "id": "decline-01",
              "partnerLine": "We're having a game night on Friday. Want to come?",
              "target": "Thanks for inviting me.",
              "translation": "谢谢你邀请我。",
              "keyChunk": "Thanks for inviting me.",
              "usageNote": "即使准备拒绝，也先回应对方的好意。",
              "alternatives": [
                "Thanks for thinking of me."
              ],
              "audioNormal": "/assets/audio/decline-01-target.m4a",
              "audioSlow": "/assets/audio/decline-01-target.m4a",
              "partnerAudio": "/assets/audio/decline-01-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "decline-02",
              "partnerLine": "Of course. It should be fun.",
              "target": "I'd love to, but I already have plans.",
              "translation": "我很想去，但我已经有安排了。",
              "keyChunk": "I'd love to, but…",
              "usageNote": "先表达意愿，再说明现实原因，拒绝更柔和。",
              "alternatives": [
                "I wish I could, but I'm busy that night."
              ],
              "audioNormal": "/assets/audio/decline-02-target.m4a",
              "audioSlow": "/assets/audio/decline-02-target.m4a",
              "partnerAudio": "/assets/audio/decline-02-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "decline-03",
              "partnerLine": "No problem. Maybe another time.",
              "target": "Could we do something next week instead?",
              "translation": "要不我们改到下周约点什么？",
              "keyChunk": "Could we… instead?",
              "usageNote": "主动提出替代方案，表示不是不想见面。",
              "alternatives": [
                "How about sometime next week?"
              ],
              "audioNormal": "/assets/audio/decline-03-target.m4a",
              "audioSlow": "/assets/audio/decline-03-target.m4a",
              "partnerAudio": "/assets/audio/decline-03-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "decline-04",
              "partnerLine": "Sure. Would Tuesday work?",
              "target": "Tuesday evening works for me.",
              "translation": "周二晚上我可以。",
              "keyChunk": "works for me",
              "usageNote": "表示某个时间或方案适合自己。",
              "alternatives": [
                "Tuesday evening is good for me."
              ],
              "audioNormal": "/assets/audio/decline-04-target.m4a",
              "audioSlow": "/assets/audio/decline-04-target.m4a",
              "partnerAudio": "/assets/audio/decline-04-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "decline-05",
              "partnerLine": "Great. We can decide where to go later.",
              "target": "Let's check in the day before.",
              "translation": "我们前一天再确认一下。",
              "keyChunk": "check in",
              "usageNote": "这里表示稍后联系并确认安排。",
              "alternatives": [
                "Let's confirm the details on Monday."
              ],
              "audioNormal": "/assets/audio/decline-05-target.m4a",
              "audioSlow": "/assets/audio/decline-05-target.m4a",
              "partnerAudio": "/assets/audio/decline-05-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            },
            {
              "id": "decline-06",
              "partnerLine": "Sounds good. I'll message you on Monday.",
              "target": "I'm looking forward to it.",
              "translation": "我很期待。",
              "keyChunk": "look forward to",
              "usageNote": "to 后面接名词或动词 ing。",
              "alternatives": [
                "I'm excited about it."
              ],
              "audioNormal": "/assets/audio/decline-06-target.m4a",
              "audioSlow": "/assets/audio/decline-06-target.m4a",
              "partnerAudio": "/assets/audio/decline-06-partner.m4a",
              "speakerMeta": {
                "source": "development-placeholder",
                "releaseAllowed": false
              }
            }
          ],
          "accessTier": "free",
          "requiredEntitlement": "premium"
        }
      ]
    }
  ]
}
