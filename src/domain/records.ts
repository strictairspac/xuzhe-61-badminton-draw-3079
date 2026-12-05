import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {
    "key": "seed",
    "label": "种子号（0 为非种子）",
    "type": "number",
    "min": 0,
    "max": 4,
    "step": 1,
    "unit": ""
  },
  {
    "key": "ready",
    "label": "最早到场",
    "type": "number",
    "min": 0,
    "max": 180,
    "step": 1,
    "unit": "分钟"
  }
]

export const seedRecords: Item[] = [
  {
    "id": "D01",
    "name": "桥东 A 组",
    "group": "桥东球社",
    "values": {
      "seed": 1,
      "ready": 0
    },
    "note": "08:00 已到"
  },
  {
    "id": "D02",
    "name": "松岸双打",
    "group": "松岸球社",
    "values": {
      "seed": 2,
      "ready": 0
    },
    "note": "08:00 已到"
  },
  {
    "id": "D03",
    "name": "滨堤组合",
    "group": "新区球社",
    "values": {
      "seed": 3,
      "ready": 30
    },
    "note": "08:30 抵达"
  },
  {
    "id": "D04",
    "name": "桥东 B 组",
    "group": "桥东球社",
    "values": {
      "seed": 4,
      "ready": 0
    },
    "note": "08:00 已到"
  },
  {
    "id": "D05",
    "name": "新区二队",
    "group": "新区球社",
    "values": {
      "seed": 0,
      "ready": 20
    },
    "note": "08:20 抵达"
  },
  {
    "id": "D06",
    "name": "松岸青年",
    "group": "松岸球社",
    "values": {
      "seed": 0,
      "ready": 5
    },
    "note": "08:05 抵达"
  }
]
