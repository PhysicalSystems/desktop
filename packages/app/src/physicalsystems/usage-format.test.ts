// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "bun:test"
import { earnedMinutes, usageShare, usageTime } from "./usage-format"

test("robot time is shown as whole hours and minutes", () => {
  for (const [seconds, expected] of [
    [0, { hours: 0, minutes: 0 }],
    [59, { hours: 0, minutes: 0 }],
    [4320, { hours: 1, minutes: 12 }],
    [50700, { hours: 14, minutes: 5 }],
    [138000, { hours: 38, minutes: 20 }],
    [-745, { hours: 0, minutes: 0 }],
  ] as const)
    expect(usageTime(seconds)).toEqual(expected)
})

test("a period's share is its time over its time plus what is left", () => {
  for (const [seconds, left, expected] of [
    [4320, 138000, 4320 / 142320],
    [50700, 138000, 50700 / 188700],
    [600, 0, 1],
    [600, -745, 1],
    [0, 138000, 0],
    [0, 0, 0],
  ] as const)
    expect(usageShare(seconds, left)).toBeCloseTo(expected, 10)
})

test("the data credit rule follows the unit", () => {
  expect(earnedMinutes({ secondsPerCredit: 60, dataCreditsPerAcceptedMinute: 5 })).toBe(5)
  expect(earnedMinutes({ secondsPerCredit: 30, dataCreditsPerAcceptedMinute: 4 })).toBe(2)
})
