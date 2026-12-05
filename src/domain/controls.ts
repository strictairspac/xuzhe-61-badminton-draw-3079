import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {
    "key": "start",
    "label": "首场偏移",
    "type": "number",
    "min": 0,
    "max": 180,
    "step": 1,
    "unit": "分钟"
  },
  {
    "key": "courts",
    "label": "并行场地",
    "type": "number",
    "min": 1,
    "max": 4,
    "step": 1,
    "unit": ""
  },
  {
    "key": "interval",
    "label": "每轮间隔",
    "type": "number",
    "min": 10,
    "max": 120,
    "step": 1,
    "unit": "分钟"
  },
  {
    "key": "clubs",
    "label": "同社首轮",
    "type": "select",
    "options": [
      "尽量避开",
      "允许交手"
    ]
  }
]

export const scenarios: Scenario[] = [
  {
    "name": "两片场地",
    "description": "首场 08:35 开打。",
    "values": {
      "start": 35,
      "courts": 2,
      "interval": 25,
      "clubs": "尽量避开"
    }
  },
  {
    "name": "抢排单场",
    "description": "首场提前至 08:00，校验到场。",
    "values": {
      "start": 0,
      "courts": 1,
      "interval": 15,
      "clubs": "尽量避开"
    }
  },
  {
    "name": "开放分区",
    "description": "延后开场，接受同社交手。",
    "values": {
      "start": 40,
      "courts": 1,
      "interval": 25,
      "clubs": "允许交手"
    }
  }
]
