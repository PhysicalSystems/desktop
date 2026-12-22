// SPDX-License-Identifier: Apache-2.0

/** Robot time as whole hours and minutes; time below zero is none. */
export function usageTime(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

/** A period's share of the credits: its time over its time plus what is left. */
export function usageShare(seconds: number, leftSeconds: number) {
  const total = Math.max(0, seconds) + Math.max(0, leftSeconds)
  return total > 0 ? Math.max(0, seconds) / total : 0
}

/** The robot time one accepted minute of demonstration earns, in minutes. */
export function earnedMinutes(unit: { secondsPerCredit: number; dataCreditsPerAcceptedMinute: number }) {
  return (unit.dataCreditsPerAcceptedMinute * unit.secondsPerCredit) / 60
}
