import { afterAll, beforeAll, expect, test } from "bun:test"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { createContext, runInContext } from "node:vm"
import { build, normalizePath } from "vite"
import solid from "vite-plugin-solid"

// Compile real Solid feature components and run their DOM in an isolated VM.
// The fixture supplies IPC/app contexts; no browser, HTTP listener, provider,
// native application, device, or real project directory is started or created.
const require = createRequire(import.meta.url)
const { Window } = await import(createRequire(require.resolve("@happy-dom/global-registrator")).resolve("happy-dom"))
const windows: InstanceType<typeof Window>[] = []
let code = ""

beforeAll(async () => {
  const fixture = resolve(import.meta.dir, "fixtures/physicalsystems")
  const feature = normalizePath(resolve(import.meta.dir, "../src/physicalsystems"))
  const contexts = [
    "../runtime/i18n/language",
    "../runtime/platform/platform",
    "../runtime/server/registry",
    "../shell/tabs/tabs",
    "../runtime/server/runtime",
    "../settings/command",
    "../runtime/persistence/storage",
    "../shell/notifications/toast",
    "../shell/routes/session",
    "@solidjs/router",
    "@opencode/ui/theme/context",
  ]
  const result = await build({
    configFile: false,
    root: fixture,
    logLevel: "error",
    define: { "import.meta.url": JSON.stringify("http://fixture.invalid/fixture.js") },
    worker: { format: "es" },
    plugins: [
      {
        name: "physicalsystems-project-fixture-contexts",
        enforce: "pre",
        resolveId(id, importer) {
          if (importer && normalizePath(importer).startsWith(feature) && contexts.includes(id))
            return normalizePath(join(fixture, "mocks.ts"))
        },
      },
      solid(),
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: join(fixture, "entry.tsx"),
        output: { format: "iife", name: "PhysicalProjectFixture", inlineDynamicImports: true },
      },
    },
  })
  const output = (Array.isArray(result) ? result[0] : result).output.find((item) => item.type === "chunk")
  if (!output || output.type !== "chunk") throw new Error("Fixture compilation did not produce JavaScript")
  code = output.code
  // The actual V2 tool registry includes the standard renderers and their
  // dependencies; compile that graph once for every isolated DOM case below.
}, 30000)

afterAll(async () => {
  await Promise.all(windows.map((window) => window.happyDOM.close()))
})

async function mount(
  empty = false,
  failProjectCreate = false,
  withoutBridge = false,
  cloud = false,
  projectLink = false,
) {
  const window = new Window({ url: "http://fixture.invalid" })
  windows.push(window)
  window.__fixtureEmpty = empty
  window.__fixtureFailProjectCreate = failProjectCreate
  window.__fixtureWithoutBridge = withoutBridge
  window.__fixtureCloud = cloud
  window.__fixtureProjectLink = projectLink
  window.document.body.innerHTML = '<div id="root"></div>'
  const context = createContext({
    ...Object.fromEntries(
      Object.getOwnPropertyNames(window)
        .filter((key) => key.endsWith("Element"))
        .map((key) => [key, window[key]]),
    ),
    window,
    document: window.document,
    navigator: window.navigator,
    TextEncoder,
    TextDecoder,
    URL,
    crypto: window.crypto,
    performance: window.performance,
    Node: window.Node,
    CustomEvent: window.CustomEvent,
    MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle.bind(window),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    atob,
    btoa,
    TextEncoder,
    TextDecoder,
    queueMicrotask,
    structuredClone,
  })
  runInContext(code, context)
  await settle()
  return {
    window,
    js<T = unknown>(script: string): T {
      return runInContext(script, context)
    },
  }
}

async function settle() {
  // Flush promise continuations and Solid effects without waiting on fixture
  // polling intervals, which intentionally stay active until DOM disposal.
  await new Promise((resolve) => setTimeout(resolve, 0))
}

test.each(["compact", "text-only"])("V2 %s timeline keeps exact-plan approval visible and scoped", async (preset) => {
  const fixture = await mount()
  fixture.js(`window.__fixture.timelinePreset(${JSON.stringify(preset)})`)
  await settle()
  const card = () => fixture.window.document.querySelector('[data-timeline-part-id="proposal-part"]')
  const approval = () => card()?.querySelector<HTMLButtonElement>("[data-ps-approve]") ?? null
  expect(approval()).not.toBeNull()
  expect(approval()!.disabled).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  card()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
  expect(approval()!.disabled).toBe(false)
  approval()!.click()
  await settle()
  expect(fixture.js("window.__fixture.calls")).toMatchObject([
    {
      type: "experiment.approveAndContinue",
      projectId: "project-a",
      conversationId: "conversation-a",
      sessionId: "session-a",
      serverId: "sidecar",
      experimentId: "experiment-a",
      expectedDigest: "digest-a",
      approved: true,
    },
  ])
  fixture.js("window.__fixture.foreignSession(true)")
  await settle()
  expect(approval()).toBeNull()
  fixture.js("window.__fixture.foreignSession(false); window.__fixture.forge(true)")
  await settle()
  expect(approval()).toBeNull()
  expect(fixture.js("window.__fixture.calls.length")).toBe(1)
})

test.each(["compact", "text-only"])(
  "V2 %s timeline preserves preferences when the Physical Systems bridge is absent",
  async (preset) => {
    const fixture = await mount(false, false, true)
    fixture.js(`window.__fixture.timelinePreset(${JSON.stringify(preset)})`)
    await settle()
    const timeline = fixture.window.document.querySelector("[data-fixture-timeline]")!
    expect(timeline.querySelector("[data-ps-approve]")).toBeNull()
    expect(timeline.querySelectorAll('[data-timeline-row="AssistantPart"]').length).toBe(preset === "compact" ? 1 : 0)
    expect(timeline.querySelectorAll('[data-component="collapsed-tool-group"]').length).toBe(
      preset === "compact" ? 1 : 0,
    )
    expect(fixture.js("window.__fixture.calls")).toEqual([])
  },
)

test("sidebar Settings invokes its app command without changing the managed project", async () => {
  const fixture = await mount()
  let opened = 0
  fixture.window.document.addEventListener("fixture:settings-open", () => opened++)
  fixture.js(`document.querySelector('[data-ps-settings]').click()`)
  await settle()

  expect(opened).toBe(1)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.js("window.__fixture.state.activeProjectId")).toBe("project-a")
})

test("shared workcells and optional cloud AI preserve the existing local session and approval", async () => {
  const fixture = await mount(false, false, false, true)
  expect(fixture.window.document.body.textContent).toContain("Your workcells, together")
  expect(fixture.window.document.querySelector("[data-ps-projects]")).toBeNull()
  expect(fixture.js("window.__fixture.cloudAccounts.calls")).toEqual(["rooms:refresh"])
  fixture.js(`document.querySelector('nav.ps-shared-sidebar button[aria-label="Cloud AI conversations"]').click()`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain("This separate permission allows AI replies")
  expect(fixture.js("window.__fixture.cloudAccounts.calls")).toEqual(["rooms:refresh", "conversations:refresh"])
  fixture.js(`document.querySelector('nav.ps-shared-sidebar button[aria-label="Sign in"]').click()`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain("INERT-CLOUD-CODE")
  expect(fixture.js("window.__fixture.cloudAccounts.calls")).toEqual([
    "rooms:refresh",
    "conversations:refresh",
    "conversations:signIn",
  ])
  expect(fixture.js("window.__fixture.portal.urls")).toEqual([])
  fixture.js(`document.querySelector('nav.ps-shared-sidebar button[aria-label="Shared workcells"]').click()`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain("Sign in with your website account")
  expect(fixture.window.document.body.textContent).not.toContain("INERT-CLOUD-CODE")
  expect(fixture.js("window.__fixture.cloudAccounts.calls")).toEqual([
    "rooms:refresh",
    "conversations:refresh",
    "conversations:signIn",
    "rooms:refresh",
  ])
  fixture.js(`document.querySelector('nav.ps-shared-sidebar button[aria-label="Local workspace"]').click()`)
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-approve]")).not.toBeNull()
  expect(fixture.window.document.querySelector<HTMLButtonElement>("[data-ps-approve]")!.disabled).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.js("window.__fixture.models.calls")).toEqual([])
  expect(fixture.js("window.__fixture.state.activeProjectId")).toBe("project-a")
  expect(fixture.js("window.__fixture.state.conversation.sessionId")).toBe("session-a")
})

test("returning from Settings restores shared mode but choosing another local tab opens that session", async () => {
  const fixture = await mount(false, false, false, true)
  const shared = () => fixture.window.document.querySelector("nav.ps-shared-sidebar")
  expect(shared()).not.toBeNull()
  fixture.js("window.__fixture.route('/settings')")
  await settle()
  expect(fixture.window.document.querySelector<HTMLElement>("[data-ps-workspace]")!.style.display).toBe("none")
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/session-a')")
  await settle()
  expect(shared()).not.toBeNull()
  expect(fixture.window.document.querySelector("[data-ps-projects]")).toBeNull()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  fixture.js("window.__fixture.route('/settings')")
  await settle()
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/session-b')")
  await settle()
  expect(Boolean(shared())).toBe(false)
  expect(fixture.window.document.querySelector("[data-ps-projects]")).not.toBeNull()
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-b")
})

test("confirming a pending website workcell unlocks editing and clears its retry and error state", async () => {
  const fixture = await mount(false, false, false, true, true)
  expect(fixture.window.document.querySelector("[data-ps-projects]")).toBeNull()
  fixture.js(`document.querySelector('nav.ps-shared-sidebar button[aria-label="Local workspace"]').click()`)
  await settle()
  fixture.js(`Array.from(document.querySelectorAll('button')).find(x=>x.textContent==='Website workcell').click()`)
  await settle()
  const dialog = () => fixture.window.document.querySelector<HTMLDialogElement>(".ps-project-website")!
  const name = () => dialog().querySelector<HTMLInputElement>('input[maxlength="120"]')!
  const fields = () => dialog().querySelector<HTMLFieldSetElement>("fieldset")!
  expect(name().value).toBe("Pending workcell")
  expect(fields().disabled).toBe(true)
  expect(dialog().querySelector('[role="alert"]')).not.toBeNull()
  fixture.js(`Array.from(document.querySelectorAll('button')).find(x=>x.textContent==='Retry saved request').click()`)
  await settle()
  expect(name().value).toBe("Confirmed workcell")
  expect(fields().disabled).toBe(false)
  expect(dialog().textContent).not.toContain("Retry saved request")
  expect(dialog().querySelector('[role="alert"]')).toBeNull()
  expect(fixture.js("window.__fixture.cloudAccounts.calls")).toEqual([
    "rooms:refresh",
    "rooms:refresh",
    "project:retry",
  ])
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.js("window.__fixture.state.activeProjectId")).toBe("project-a")
})

test("company portal opens only on click and reports failed browser handoffs without changing the project", async () => {
  const fixture = await mount()
  expect(fixture.js("window.__fixture.portal.urls")).toEqual([])
  fixture.js(`document.querySelector('[data-action="physicalsystems-account"]').click()`)
  expect(fixture.window.document.querySelector("[data-ps-company-models]")?.textContent).toContain(
    "Company models portal",
  )
  fixture.js(`document.querySelector('[data-ps-company-models]').click()`)
  await settle()
  expect(fixture.js("window.__fixture.portal.urls")).toEqual(["https://physicalsystems.ai/model-delivery"])
  expect(fixture.js("window.__fixture.portal.notices")).toEqual([])
  fixture.js(`window.__fixture.portal.result=false; document.querySelector('[data-ps-company-models]').click()`)
  await settle()
  expect(fixture.js("window.__fixture.portal.notices[0]")).toEqual({
    title: "Could not open your browser",
    description: "Open https://physicalsystems.ai/model-delivery in your browser to access your company models.",
  })
  fixture.js(`window.__fixture.portal.result='throw'; document.querySelector('[data-ps-company-models]').click()`)
  await settle()
  expect(fixture.js("window.__fixture.portal.notices.length")).toBe(2)
  expect(fixture.window.document.querySelector("[data-ps-company-models]")?.hasAttribute("disabled")).toBe(false)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.js("window.__fixture.state.activeProjectId")).toBe("project-a")
})

test("native account menu and separate robot picker keep the model choice and logout isolated from chat and devices", async () => {
  const fixture = await mount()
  const text = () => fixture.window.document.body.textContent ?? ""
  const trigger = () => fixture.window.document.querySelector('[data-action="prompt-robot-model"]')!
  const rows = () =>
    Array.from(fixture.window.document.querySelectorAll<HTMLButtonElement>(".ps-model-versions .ps-model-row"))
  fixture.js(
    `document.querySelector('[data-action="physicalsystems-account"]').click(); document.querySelector('[data-model-sign-in]').click()`,
  )
  await settle()
  expect(fixture.js("window.__fixture.models.calls")).toEqual(["signIn"])
  expect(text()).toContain("1234567890ABCDEF")
  fixture.js("window.__fixture.models.approve()")
  expect(fixture.window.document.querySelector('[data-action="physicalsystems-account"]')?.textContent).toContain(
    "Lienert Fixture",
  )
  expect(trigger().textContent).toContain("Norbert 1.2")
  fixture.js(`document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}))`)
  const refreshes = fixture.js<number>("window.__fixture.models.refreshes")
  trigger().dispatchEvent(new fixture.window.MouseEvent("click", { bubbles: true }))
  await settle()
  // Opening the menu refreshes the list; it shows display names newest first and nothing else.
  expect(fixture.js("window.__fixture.models.refreshes")).toBe(refreshes + 1)
  expect(fixture.js("window.__fixture.models.calls")).toEqual(["signIn"])
  expect(rows().map((row) => row.textContent)).toEqual(["Norbert 1.2", "Norbert 1.1", "Norbert 1.0"])
  expect(rows().map((row) => row.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"])
  const menu = () => fixture.window.document.querySelector(".ps-model-list")!.textContent
  for (const removed of ["SmolVLA", "Pretrained", "Refresh", "Clear selection", "bbbbbbbb", "Company models"])
    expect(menu()).not.toContain(removed)
  rows()[2].click()
  await settle()
  expect(fixture.js("window.__fixture.models.calls").at(-1)).toBe("select:norbert-1.0")
  expect(trigger().textContent).toContain("Norbert 1.0")
  expect(rows().map((row) => row.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"])
  const whatsNew = Array.from(fixture.window.document.querySelectorAll<HTMLButtonElement>(".ps-model-row")).find(
    (row) => row.textContent?.includes("What's new"),
  )!
  expect(whatsNew.textContent).toContain("1.2")
  expect(fixture.window.document.querySelector(".ps-model-notes")).toBeNull()
  whatsNew.click()
  await settle()
  const notes = fixture.window.document.querySelector(".ps-model-notes")!
  expect(notes.querySelector("strong")?.textContent).toBe("Norbert 1.2")
  expect(notes.textContent).toContain("Dec 15, 2026")
  expect(Array.from(notes.querySelectorAll("li")).map((item) => item.textContent)).toEqual([
    "Steadier grasps",
    "Slows down near the table edge",
  ])
  fixture.js(
    `document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})); document.querySelector('[data-action="physicalsystems-account"]').click(); document.querySelector('[data-model-sign-out]').click()`,
  )
  await settle()
  expect(fixture.js("window.__fixture.models.state.selection")).toBeNull()
  expect(text()).not.toContain("fixture@example.invalid")
  expect(trigger().textContent).toContain("Robot model")
  fixture.js(`document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'}))`)
  trigger().dispatchEvent(new fixture.window.MouseEvent("click", { bubbles: true }))
  await settle()
  const signedOut = fixture.window.document.querySelector(".ps-model-list")!
  expect(signedOut.textContent).toContain("Sign in to see your robot models.")
  expect(signedOut.querySelector(".ps-model-versions")).toBeNull()
  Array.from(signedOut.querySelectorAll("button"))
    .find((button) => button.textContent === "Sign in")!
    .click()
  await settle()
  expect(fixture.js("window.__fixture.models.calls").at(-1)).toBe("signIn")
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("usage gauge appears for a signed-in account with usage, summarizes it, and opens Settings, Usage", async () => {
  const fixture = await mount()
  const gauge = () => fixture.window.document.querySelector<HTMLButtonElement>(".ps-usage-gauge")
  const refresh = async () => {
    fixture.window.document.dispatchEvent(new fixture.window.Event("visibilitychange"))
    await settle()
  }
  expect(gauge()).toBeNull()
  fixture.js("window.__fixture.models.approve()")
  await settle()
  expect(gauge()?.getAttribute("aria-label")).toBe("Usage: 29% of your credits used")
  const fill = gauge()!.querySelector(".ps-usage-ring-fill")!.getAttribute("stroke-dasharray")!.split(" ").map(Number)
  expect(fill[0] / fill[1]).toBeCloseTo(0.288, 3)
  gauge()!.dispatchEvent(new fixture.window.Event("pointerenter"))
  await settle()
  const panel = fixture.window.document.querySelector(".ps-usage-panel")!
  expect(Array.from(panel.querySelectorAll("dt, dd")).map((item) => item.textContent)).toEqual([
    "Current session",
    "1 h 12 min · 72 credits",
    "This week",
    "14 h 5 min · 845 credits",
    "Data credits earned this week",
    "230 credits",
  ])
  expect(panel.querySelector("p")?.textContent).toBe("Left: 2,300 credits, about 38 h of robot time")
  const opened: unknown[] = []
  fixture.window.document.addEventListener("fixture:settings-open", (event: CustomEvent) => opened.push(event.detail))
  Array.from(panel.querySelectorAll("button"))
    .find((button) => button.textContent === "See all")!
    .click()
  await settle()
  expect(opened).toEqual(["usage"])
  expect(fixture.window.document.querySelector(".ps-usage-panel")).toBeNull()
  fixture.js("window.__fixture.usage.mode = 'unavailable'")
  await refresh()
  expect(gauge()).toBeNull()
  fixture.js("window.__fixture.usage.mode = 'ready'")
  await refresh()
  expect(gauge()).not.toBeNull()
  fixture.js(
    `document.querySelector('[data-action="physicalsystems-account"]').click(); document.querySelector('[data-model-sign-out]').click()`,
  )
  await settle()
  await settle()
  expect(gauge()).toBeNull()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("Settings, Usage shows credits, robot time and data credits, and only what has data behind it", async () => {
  const fixture = await mount()
  const page = () => fixture.window.document.querySelector("[data-fixture-usage-page]")!
  const show = async (script: string) => {
    fixture.js(`${script}; window.__fixture.usagePage(false)`)
    await settle()
    fixture.js("window.__fixture.usagePage(true)")
    await settle()
    await settle()
  }
  await show("")
  expect(page().textContent).toContain("Sign in to see your usage.")
  await show("window.__fixture.models.approve()")
  expect(page().querySelector(".ps-usage-balance")?.textContent).toBe("2,300 creditsabout 38 h of robot time")
  const periods = Array.from(page().querySelectorAll(".ps-usage-period"))
  expect(periods.map((row) => row.querySelector('[data-slot="settings-row-title"]')?.textContent)).toEqual([
    "Current session",
    "This week",
  ])
  expect(periods[0].textContent).toContain("Norbert 1.2")
  expect(periods.map((row) => row.querySelector(".ps-usage-figures")?.textContent)).toEqual([
    "1 h 12 min72 credits",
    "14 h 5 min845 credits",
  ])
  // Each bar is that period's time over its time plus what is left.
  const widths = periods.map((row) => parseFloat((row.querySelector(".ps-usage-bar i") as HTMLElement).style.width))
  expect(widths[0]).toBeCloseTo((4320 / (4320 + 138000)) * 100, 3)
  expect(widths[1]).toBeCloseTo((50700 / (50700 + 138000)) * 100, 3)
  expect(page().querySelector("[data-usage-rule]")?.textContent).toBe(
    "Robot time counts only while the robot is moving.",
  )
  expect(page().textContent).toContain("Credits are added by Physical Systems for now.")
  expect(page().textContent).toContain("+230 credits added this week")
  expect(page().textContent).toContain("46 min of accepted demonstrations earned 3 h 50 min of robot time")
  expect(page().textContent).toContain("1 accepted minute earns 5 minutes of robot time")
  for (const absent of ["Buy", "top-up", "Top-up", "limit", "review"]) expect(page().textContent).not.toContain(absent)
  await show(
    "window.__fixture.usage.purchases = true; window.__fixture.usage.session = false; window.__fixture.usage.balance = -12",
  )
  expect(page().textContent).not.toContain("Credits are added by Physical Systems for now.")
  expect(page().querySelectorAll(".ps-usage-period")).toHaveLength(1)
  expect(page().textContent).toContain("Nothing is being counted right now.")
  expect(page().querySelector(".ps-usage-balance")?.textContent).toBe("-12 creditsno robot time left")
  await show("window.__fixture.usage.mode = 'unavailable'")
  expect(page().textContent).toContain("Usage is not available yet.")
  expect(page().querySelector(".ps-usage-balance")).toBeNull()
})

test("creating a project from a linked old chat opens its own conversation without reselecting the old project", async () => {
  const fixture = await mount()
  fixture.js(`
    window.__fixture.holdNavigation=true;
    document.querySelector('.ps-create-project').click();
    const dialog=document.querySelector('[data-ps-project-create]');
    const input=dialog.querySelector('input');
    input.value='Simulation test';
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
    dialog.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  `)
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create", "session.bind"])
  expect(fixture.js("window.__fixture.sessions.created")).toEqual([
    { agent: "physical-systems", location: { directory: "/fixture/managed/project-created-2" } },
  ])
  expect(fixture.js("window.__fixture.calls[1]")).toMatchObject({
    type: "session.bind",
    projectId: "project-created-2",
    serverId: "sidecar",
    sessionId: "session-created-1",
  })
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-a")
  expect(fixture.js("window.__fixture.state.activeProjectId")).toBe("project-created-2")
  fixture.js("window.__fixture.flushNavigation()")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create", "session.bind"])
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
  expect(fixture.window.document.querySelector("[data-ps-project-create]")).toBeNull()
  expect(fixture.js("window.__fixture.errors")).toEqual([])
})

test("new conversation keeps its binding while navigation away from the old linked chat is delayed", async () => {
  const fixture = await mount()
  fixture.js(`window.__fixture.holdNavigation=true; document.querySelector('[data-ps-new-conversation]').click()`)
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["session.bind"])
  expect(fixture.js("window.__fixture.state.conversation.sessionId")).toBe("session-created-1")
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-a")
  fixture.js("window.__fixture.flushNavigation()")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["session.bind"])
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
})

test("an unrelated chat offers a named new conversation instead of a link that will fail", async () => {
  const fixture = await mount()
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/unrelated', '/fixture/unrelated')")
  expect(fixture.window.document.querySelector("[data-ps-link-conversation]")).toBeNull()
  const recovery = fixture.window.document.querySelector("[data-ps-new-conversation]")
  expect(recovery?.textContent).toContain("New conversation in Alignment lab")
  recovery?.click()
  await settle()
  expect(fixture.js("window.__fixture.sessions.created")).toEqual([
    { agent: "physical-systems", location: { directory: "/fixture/a" } },
  ])
  expect(fixture.js("window.__fixture.calls")).toHaveLength(1)
  expect(fixture.js("window.__fixture.calls[0]")).toMatchObject({
    type: "session.bind",
    projectId: "project-a",
    sessionId: "session-created-1",
  })
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
})

test("known matching folder preserves manual linking, while unknown metadata does not offer it", async () => {
  const fixture = await mount()
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/unknown')")
  expect(fixture.window.document.querySelector("[data-ps-link-conversation]")).toBeNull()
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/same-folder', '/fixture/a/')")
  expect(fixture.window.document.querySelector("[data-ps-link-conversation]")?.textContent).toContain(
    "Link this conversation to Alignment lab",
  )
})

test("a rejected binding keeps the old chat, explains recovery, and reuses the created session on retry", async () => {
  const fixture = await mount()
  fixture.js(`
    window.__fixture.route('/server/c2lkZWNhcg==/session/unrelated', '/fixture/unrelated');
    window.__fixture.failBinding=true;
    document.querySelector('[data-ps-new-conversation]').click();
  `)
  await settle()
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/unrelated")
  expect(fixture.window.document.body.textContent).toContain(
    "This conversation could not be linked to the selected project folder.",
  )
  expect(fixture.window.document.body.textContent).not.toContain("MODEL_SESSION_SCOPE_MISMATCH")
  fixture.js(`window.__fixture.failBinding=false; document.querySelector('[data-ps-new-conversation]').click()`)
  await settle()
  expect(fixture.js("window.__fixture.sessions.created")).toHaveLength(1)
  expect(fixture.js("window.__fixture.calls.filter(call => call.type === 'session.bind')")).toHaveLength(2)
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
})

test("first launch creates one managed workspace and chat without a folder dialog or duplication on remount", async () => {
  const fixture = await mount(true)
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create", "session.bind"])
  expect(fixture.js("window.__fixture.calls[0]")).toMatchObject({
    type: "project.create",
    name: "My workspace",
    connection: { type: "simulation" },
  })
  expect(fixture.js("window.__fixture.sessions.created")).toEqual([
    { agent: "physical-systems", location: { directory: "/fixture/managed/project-created-0" } },
  ])
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
  expect(fixture.window.document.querySelector("[data-ps-project-create]")).toBeNull()
  fixture.js("window.__fixture.gate(false)")
  fixture.js("window.__fixture.gate(true)")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create", "session.bind"])
  expect(fixture.js("window.__fixture.sessions.created")).toHaveLength(1)
  expect(fixture.js("window.__fixture.errors")).toEqual([])
})

test("failed first-launch preparation does not automatically retry and can recover through explicit project creation", async () => {
  const fixture = await mount(true, true)
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create"])
  expect(fixture.js("window.__fixture.sessions.created")).toHaveLength(0)
  expect(fixture.window.document.body.textContent).toContain(
    "Your workspace could not be prepared. Use New project to try again.",
  )
  fixture.js("window.__fixture.emit(); window.__fixture.emit(); window.__fixture.emit()")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual(["project.create"])
  fixture.js(`
    window.__fixture.failProjectCreate=false;
    document.querySelector('.ps-create-project').click();
    const dialog=document.querySelector('[data-ps-project-create]');
    const input=dialog.querySelector('input');
    input.value='Recovered workspace';
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
    dialog.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  `)
  await settle()
  expect(fixture.js("window.__fixture.calls.map(call => call.type)")).toEqual([
    "project.create",
    "project.create",
    "session.bind",
  ])
  expect(fixture.js("window.__fixture.pathname()")).toBe("/server/c2lkZWNhcg==/session/session-created-1")
})

test("opening simulation Setup never refreshes device commissioning or shows a connection error", async () => {
  const fixture = await mount()
  fixture.js(`
    window.__fixture.state.projects[0].connection.status='connected';
    window.__fixture.emit();
    document.querySelector('[data-ps-tab="setup"]').click();
  `)
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.window.document.querySelector("[data-ps-commissioning]")).toBeNull()
  expect(fixture.window.document.querySelector('[role="alert"]')).toBeNull()
  fixture.js(`
    document.querySelector('[data-ps-tab="devices"]').click();
    document.querySelector('[data-ps-tab="setup"]').click();
    window.__fixture.emit(); window.__fixture.emit();
  `)
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.js("window.__fixture.errors")).toEqual([])
  expect(fixture.window.document.querySelector('[role="alert"]')).toBeNull()
})

test.each(["local", "ssh"] as const)(
  "%s Node commissioning refresh waits for connection and permits explicit retry",
  async (kind) => {
    const fixture = await mount()
    fixture.js(`
    window.__fixture.state.projects[0].connection.kind=${JSON.stringify(kind)};
    window.__fixture.emit();
    document.querySelector('[data-ps-tab="setup"]').click();
  `)
    await settle()
    expect(fixture.js("window.__fixture.calls")).toEqual([])
    expect(fixture.js("document.querySelector('[data-ps-commissioning-refresh]').disabled")).toBe(true)
    fixture.js(`
    window.__fixture.state.projects[0].connection.status='connected';
    window.__fixture.emit();
  `)
    await settle()
    expect(fixture.js("window.__fixture.calls.map(x=>x.type)")).toEqual(["workcell.commissioning.refresh"])
    expect(fixture.js("document.querySelector('[data-ps-commissioning-refresh]').disabled")).toBe(false)
    fixture.js("document.querySelector('[data-ps-commissioning-refresh]').click()")
    await settle()
    expect(fixture.js("window.__fixture.calls.map(x=>x.type)")).toEqual([
      "workcell.commissioning.refresh",
      "workcell.commissioning.refresh",
    ])
    expect(fixture.js("window.__fixture.errors")).toEqual([])
  },
)

async function gripperFixture() {
  const fixture = await mount()
  fixture.js(`
    window.__fixture.state.projects[0].connection.kind='local';
    window.__fixture.state.projects[0].connection.status='connected';
    window.__fixture.emit({workcell:{commissioning:{
      available:true,fresh:true,receivedAt:Date.now(),maximumAgeMs:5000,pending:null,stopPending:false,message:null,
      status:{contractVersion:'physicalsystems-gripper-check-v1',nodeSessionId:'node-a',
        configuration:{id:'gripper-a',digest:'config-a',displayName:'Gripper fixture',deviceIdentity:'fake-robot',
          calibrationDigest:'calibration-a',minimum:20,maximum:60,maximumDelta:5,maximumDurationSeconds:4,
          maximumStep:1,stepIntervalSeconds:0.1,tolerance:0.5},
        inspection:{id:'inspect-a',digest:'inspection-a',observedAt:new Date().toISOString(),
          expiresAt:new Date(Date.now()+30000).toISOString(),ready:true,positions:{gripper:30},
          torqueEnabled:{gripper:false},checks:[],gripperPosition:30},trial:null,
        canInspect:true,canPrepare:true,canApprove:false,canStop:false,blockedReason:null}
    }}});
    document.querySelector('[data-ps-tab="setup"]').click();
  `)
  await settle()
  return fixture
}

async function gripperProposal(fixture: Awaited<ReturnType<typeof mount>>) {
  fixture.js(`
    const view=window.__fixture.state.workcell.commissioning;
    view.status.trial={trialId:'trial-a',digest:'plan-a',phase:'WAITING_FOR_APPROVAL',
      approvalExpiresAt:new Date(Date.now()+30000).toISOString(),startPosition:30,targetPosition:33,
      maximumDurationSeconds:4,latestPosition:null,stopStatus:null,message:null};
    view.status.canPrepare=false; view.status.canApprove=true; view.status.canStop=true;
    window.__fixture.emit();
  `)
  await settle()
}

test("gripper Setup does not inspect or move on mount and prepares only a bounded explicit target", async () => {
  const fixture = await gripperFixture()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  for (const invalid of ["", "70", "36", "30", "30.4"]) {
    fixture.js(`{const input=document.querySelector('[data-ps-commissioning-target]');
      input.value=${JSON.stringify(invalid)};input.dispatchEvent(new window.Event('input',{bubbles:true}));}`)
    await settle()
    expect(fixture.js("document.querySelector('[data-ps-commissioning-prepare]').disabled")).toBe(true)
  }
  fixture.js(`{const input=document.querySelector('[data-ps-commissioning-target]');
    input.value='33';input.dispatchEvent(new window.Event('input',{bubbles:true}));}`)
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-commissioning-prepare]').disabled")).toBe(false)
  fixture.js("document.querySelector('[data-ps-commissioning-prepare]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([
    {
      type: "workcell.commissioning.prepare",
      projectId: "project-a",
      conversationId: "conversation-a",
      serverId: "sidecar",
      sessionId: "session-a",
      connectionGeneration: 7,
      configurationDigest: "config-a",
      inspectionDigest: "inspection-a",
      targetPosition: 33,
    },
  ])
})

test("gripper approval resets on plan, Node session, configuration and freshness changes", async () => {
  const fixture = await gripperFixture()
  await gripperProposal(fixture)
  expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(true)
  for (const change of [
    "view.status.trial.digest='plan-b'",
    "view.status.nodeSessionId='node-b'",
    "view.status.configuration.digest='config-b'",
    "view.receivedAt=Date.now()-6000",
  ]) {
    fixture.js("document.querySelector('[data-ps-commissioning-consent]').click()")
    await settle()
    expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(false)
    fixture.js(`{const view=window.__fixture.state.workcell.commissioning;${change};window.__fixture.emit()}`)
    await settle()
    expect(fixture.js("document.querySelector('[data-ps-commissioning-consent]').checked")).toBe(false)
    expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(true)
  }
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  fixture.js(`window.__fixture.state.workcell.commissioning.receivedAt=Date.now();window.__fixture.emit()`)
  await settle()
  fixture.js("document.querySelector('[data-ps-commissioning-consent]').click()")
  await settle()
  fixture.js("document.querySelector('[data-ps-commissioning-approve]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([
    {
      type: "workcell.commissioning.approve",
      projectId: "project-a",
      conversationId: "conversation-a",
      serverId: "sidecar",
      sessionId: "session-a",
      connectionGeneration: 7,
      trialId: "trial-a",
      trialDigest: "plan-b",
      approved: true,
    },
  ])
})

test("fresh polling preserves consent for the same exact gripper plan", async () => {
  const fixture = await gripperFixture()
  await gripperProposal(fixture)
  fixture.js("document.querySelector('[data-ps-commissioning-consent]').click()")
  await settle()
  fixture.js("window.__fixture.state.workcell.commissioning.receivedAt=Date.now();window.__fixture.emit()")
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-commissioning-consent]').checked")).toBe(true)
  expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(false)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("missing commissioning status requests metadata once and explains absent host configuration", async () => {
  const fixture = await gripperFixture()
  fixture.js("window.__fixture.state.workcell.commissioning.status=null;window.__fixture.emit()")
  await settle()
  fixture.js("window.__fixture.emit();window.__fixture.emit()")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(x=>x.type)")).toEqual(["workcell.commissioning.refresh"])
  fixture.js(`window.__fixture.state.workcell.commissioning.status={
    contractVersion:'physicalsystems-gripper-check-v1',nodeSessionId:'node-a',configuration:null,
    inspection:null,trial:null,canInspect:false,canPrepare:false,canApprove:false,canStop:false,
    blockedReason:'No reviewed gripper configuration is installed on this Node.'};window.__fixture.emit()`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain(
    "No reviewed gripper configuration is installed on this Node.",
  )
  expect(fixture.window.document.querySelector("[data-ps-commissioning-inspect]")).toBeNull()
})

test("confirmed motor stop does not hide an unknown gripper trial outcome", async () => {
  const fixture = await gripperFixture()
  await gripperProposal(fixture)
  fixture.js(`{
    const status=window.__fixture.state.workcell.commissioning.status;
    status.trial.phase='OUTCOME_UNKNOWN';status.trial.stopStatus='STOPPED';
    window.__fixture.emit({activeCommissioning:[{projectId:'project-a',projectName:'First robot',
      conversationId:'conversation-a',serverId:'sidecar',sessionId:'session-a',connectionGeneration:7,
      status,trialId:'trial-a',nodeSessionId:'node-a',canStop:true,stopPending:false}]});
  }`)
  await settle()
  const trial = fixture.window.document.querySelector("[data-ps-commissioning-trial]")!
  expect(trial.textContent).toContain("Outcome unknown")
  expect(trial.textContent).toContain("Stop status")
  expect(trial.textContent).toContain("Stopped")
  expect(
    fixture.js(
      "document.querySelector('[data-ps-stop=\"commissioning:project-a:trial-a\"]').closest('.ps-operation').textContent",
    ),
  ).toContain("Outcome unknown")
  expect(fixture.window.document.querySelector("[data-ps-commissioning-approve]")).toBeNull()
})

test("gripper inspection violations and expired approvals remain blocked", async () => {
  const fixture = await gripperFixture()
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.status.inspection.ready=false;
    view.status.inspection.checks=[{code:'joint-limit',state:'violated',message:'Elbow outside calibration range'}];
    view.status.canPrepare=false;window.__fixture.emit();
  }`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain("Elbow outside calibration range")
  expect(fixture.js("document.querySelector('[data-ps-commissioning-prepare]').disabled")).toBe(true)
  await gripperProposal(fixture)
  fixture.js(
    `window.__fixture.state.workcell.commissioning.status.trial.approvalExpiresAt=new Date(0).toISOString();window.__fixture.emit()`,
  )
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-commissioning-consent]').disabled")).toBe(true)
  expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("gripper Stop retains original ownership outside the selected conversation and behind its connection gate", async () => {
  const fixture = await gripperFixture()
  await gripperProposal(fixture)
  fixture.js(`{
    const status=window.__fixture.state.workcell.commissioning.status;
    status.trial.phase='OUTCOME_UNKNOWN';status.trial.stopStatus='STOP_UNCONFIRMED';
    window.__fixture.emit({activeCommissioning:[{projectId:'project-a',projectName:'First robot',
      conversationId:'conversation-a',serverId:'sidecar',sessionId:'session-a',connectionGeneration:7,
      status,trialId:'trial-a',nodeSessionId:'node-a',canStop:true,stopPending:false}],
      activeProjectId:'project-b',activeConversationId:'conversation-b',connectionGeneration:9,
      conversation:window.__fixture.state.projects[1].conversations[0],workcell:null});
    window.__fixture.gate(false);
  }`)
  await settle()
  expect(fixture.js("!!document.querySelector('[data-ps-stop=\"commissioning:project-a:trial-a\"]')")).toBe(true)
  fixture.js("document.querySelector('[data-ps-stop=\"commissioning:project-a:trial-a\"]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls.filter(x=>x.type==='workcell.commissioning.stop')")).toEqual([
    {
      type: "workcell.commissioning.stop",
      projectId: "project-a",
      conversationId: "conversation-a",
      serverId: "sidecar",
      sessionId: "session-a",
      connectionGeneration: 7,
      trialId: "trial-a",
      reason: "operator-requested-stop",
    },
  ])
})

async function recoveryFixture() {
  const fixture = await gripperFixture()
  await gripperProposal(fixture)
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.unresolved=true;
    view.status.trial.phase='OUTCOME_UNKNOWN';view.status.trial.stopStatus='STOPPED';
    view.status.trialNodeSessionId='node-a';view.status.canInspect=false;
    view.status.canPrepare=false;view.status.canApprove=false;view.status.canInspectRecovery=true;
    window.__fixture.emit({activeCommissioning:[{projectId:'project-a',projectName:'First robot',
      conversationId:'conversation-a',serverId:'sidecar',sessionId:'session-a',connectionGeneration:7,
      status:view.status,trialId:'trial-a',nodeSessionId:'node-a',canStop:true,stopPending:false}]});
  }`)
  await settle()
  return fixture
}

async function recoveryOffer(fixture: Awaited<ReturnType<typeof mount>>) {
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.recoveryAvailable=true;view.recoveryFresh=true;view.recoveryReceivedAt=Date.now();
    view.recoveryStatus=JSON.parse(JSON.stringify(view.status));
    view.recoveryStatus.nodeSessionId='node-b';view.recoveryStatus.canConfirmRecovery=true;
    view.recoveryStatus.recovery={id:'recovery-a',digest:'recovery-digest-a',trialId:'trial-a',
      trialDigest:'plan-a',trialNodeSessionId:'node-a',nodeSessionId:'node-b',configurationDigest:'config-a',
      deviceIdentity:'fake-robot',observedAt:new Date().toISOString(),
      expiresAt:new Date(Date.now()+30000).toISOString(),ready:true,positions:{gripper:30},
      torqueEnabled:{gripper:false},checks:[{code:'torque-off',state:'met',message:'Every motor is stopped.'}]};
    window.__fixture.emit();
  }`)
  await settle()
}

test("reviewing an unknown gripper trial opens no device and requests only an explicit recovery inspection", async () => {
  const fixture = await recoveryFixture()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  expect(fixture.window.document.querySelector("[data-ps-commissioning-trial]")?.textContent).toContain(
    "Outcome unknown",
  )
  expect(fixture.window.document.querySelector("[data-ps-commissioning-trial]")?.textContent).toContain("Stopped")
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.available=false;view.fresh=false;view.receivedAt=null;
    window.__fixture.emit();
  }`)
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-recovery-inspect]').disabled")).toBe(false)
  fixture.js("document.querySelector('[data-ps-recovery-inspect]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([
    {
      type: "workcell.commissioning.recoveryInspect",
      projectId: "project-a",
      conversationId: "conversation-a",
      serverId: "sidecar",
      sessionId: "session-a",
      connectionGeneration: 7,
      trialId: "trial-a",
      trialDigest: "plan-a",
    },
  ])
})

test("recovery confirmation requires exact consent and never prepares or approves a new gripper trial", async () => {
  const fixture = await recoveryFixture()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await recoveryOffer(fixture)
  expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  fixture.js("document.querySelector('[data-ps-recovery-consent]').click()")
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(false)
  fixture.js("document.querySelector('[data-ps-recovery-confirm]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls")).toEqual([
    {
      type: "workcell.commissioning.recoveryConfirm",
      projectId: "project-a",
      conversationId: "conversation-a",
      serverId: "sidecar",
      sessionId: "session-a",
      connectionGeneration: 7,
      trialId: "trial-a",
      trialDigest: "plan-a",
      recoveryDigest: "recovery-digest-a",
      confirmed: true,
    },
  ])
})

test("recovery consent resets for changed evidence or owner and ordinary polling cannot renew it", async () => {
  const fixture = await recoveryFixture()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  for (const change of [
    "view.recoveryStatus.recovery.digest='another-recovery'",
    "view.recoveryStatus.recovery.trialDigest='another-trial'",
    "view.recoveryStatus.recovery.trialNodeSessionId='another-origin'",
    "view.recoveryStatus.nodeSessionId='another-node-session'",
    "view.recoveryStatus.configuration.digest='another-configuration'",
    "view.recoveryStatus.configuration.deviceIdentity='another-robot'",
    "view.recoveryAvailable=false",
    "view.recoveryFresh=false",
    "view.recoveryReceivedAt=Date.now()-6000;view.receivedAt=Date.now();view.fresh=true",
    "view.recoveryStatus.recovery.expiresAt=new Date(0).toISOString()",
  ]) {
    await recoveryOffer(fixture)
    fixture.js("document.querySelector('[data-ps-recovery-consent]').click()")
    await settle()
    expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(false)
    fixture.js(`{const view=window.__fixture.state.workcell.commissioning;${change};window.__fixture.emit()}`)
    await settle()
    expect(fixture.js("document.querySelector('[data-ps-recovery-consent]')?.checked ?? false")).toBe(false)
    expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]')?.disabled ?? true")).toBe(true)
    if (change.includes("recoveryReceivedAt"))
      expect(fixture.window.document.body.textContent).toContain("Recovery status is no longer current.")
  }
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("fresh recovery polling preserves exact consent while disconnected or blocked recovery cannot confirm", async () => {
  const fixture = await recoveryFixture()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await recoveryOffer(fixture)
  fixture.js("document.querySelector('[data-ps-recovery-consent]').click()")
  await settle()
  fixture.js("window.__fixture.state.workcell.commissioning.recoveryReceivedAt=Date.now();window.__fixture.emit()")
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-recovery-consent]').checked")).toBe(true)
  fixture.js("window.__fixture.state.workcell.commissioning.pending='recoveryInspect';window.__fixture.emit()")
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-inspect]")?.textContent).toContain(
    "Checking robot state",
  )
  expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(true)
  expect(fixture.js("document.querySelector('[data-ps-stop=\"commissioning:project-a:trial-a\"]').disabled")).toBe(
    false,
  )
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.pending=null;
    view.recoveryStatus.recovery.ready=false;
    view.recoveryStatus.recovery.checks=[{code:'worker',state:'violated',message:'The previous worker has not settled.'}];
    window.__fixture.emit();
  }`)
  await settle()
  expect(fixture.window.document.body.textContent).toContain("The previous worker has not settled.")
  expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(true)
  await recoveryOffer(fixture)
  fixture.js("window.__fixture.state.projects[0].connection.status='offline';window.__fixture.emit()")
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-recovery-inspect]').disabled")).toBe(true)
  expect(fixture.js("document.querySelector('[data-ps-recovery-confirm]').disabled")).toBe(true)
  expect(fixture.js("document.querySelector('[data-ps-stop=\"commissioning:project-a:trial-a\"]').disabled")).toBe(
    false,
  )
  fixture.js("window.__fixture.state.projects[0].connection.kind='simulation';window.__fixture.emit()")
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-commissioning-recovery]")).toBeNull()
  expect(fixture.window.document.querySelector('[data-ps-stop="commissioning:project-a:trial-a"]')).not.toBeNull()
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("recovery consent cannot follow a changed connection generation or another conversation", async () => {
  const fixture = await recoveryFixture()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await recoveryOffer(fixture)
  fixture.js("document.querySelector('[data-ps-recovery-consent]').click()")
  await settle()
  fixture.js("window.__fixture.emit({connectionGeneration:8})")
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-confirm]")).toBeNull()
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await settle()
  expect(fixture.js("document.querySelector('[data-ps-recovery-consent]').checked")).toBe(false)
  fixture.js("document.querySelector('[data-ps-recovery-consent]').click()")
  await settle()
  fixture.js("window.__fixture.route('/server/c2lkZWNhcg==/session/session-b')")
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-confirm]")).toBeNull()
  expect(fixture.window.document.querySelector('[data-ps-stop="commissioning:project-a:trial-a"]')).not.toBeNull()
  expect(fixture.js("window.__fixture.calls.filter(x=>x.type.startsWith('workcell.commissioning.'))")).toEqual([])
})

test("verified recovery is separate from the historical unknown result and cannot authorize another trial", async () => {
  const fixture = await recoveryFixture()
  await recoveryOffer(fixture)
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.recoveryStatus.recoveryClearance={id:'clearance-a',digest:'clearance-digest-a',trialId:'trial-a',
      trialDigest:'plan-a',trialNodeSessionId:'node-a',nodeSessionId:'prior-confirmation-session',
      configurationDigest:'config-a',deviceIdentity:'fake-robot',recoveryDigest:'recovery-digest-a',
      confirmedAt:new Date().toISOString(),inspectionDigest:'fresh-check-a',priorRunDigest:'run-digest-a',priorRevision:7};
    window.__fixture.emit();
  }`)
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-review]")).not.toBeNull()
  expect(fixture.window.document.querySelector('[data-ps-stop="commissioning:project-a:trial-a"]')).not.toBeNull()
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.unresolved=false;view.status.canInspect=true;view.status.inspection=null;
    window.__fixture.emit({activeCommissioning:[]});
  }`)
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-receipt]")?.textContent).toContain(
    "Recovery completed",
  )
  expect(fixture.window.document.querySelector("[data-ps-commissioning-trial]")?.textContent).toContain(
    "Outcome unknown",
  )
  expect(fixture.window.document.querySelector("[data-ps-recovery-confirm]")).toBeNull()
  expect(fixture.js("document.querySelector('[data-ps-commissioning-prepare]').disabled")).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.status.recoveryClearance=view.recoveryStatus.recoveryClearance;
    view.status.trial={...view.status.trial,trialId:'trial-new',digest:'new-plan',
      phase:'WAITING_FOR_APPROVAL',stopStatus:null,approvalExpiresAt:new Date(Date.now()+30000).toISOString()};
    view.status.canApprove=true;window.__fixture.emit();
  }`)
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-recovery-receipt]")?.textContent).toContain(
    "Previous recovery",
  )
  expect(fixture.window.document.querySelector("[data-ps-recovery-receipt]")?.textContent).toContain("trial-a")
  expect(fixture.window.document.querySelector("[data-ps-recovery-review]")).toBeNull()
  expect(fixture.window.document.querySelector("[data-ps-recovery-inspect]")).toBeNull()
  expect(fixture.js("document.querySelector('[data-ps-commissioning-consent]').checked")).toBe(false)
  expect(fixture.js("document.querySelector('[data-ps-commissioning-approve]').disabled")).toBe(true)
  expect(fixture.js("window.__fixture.calls")).toEqual([])
})

test("a retained interrupted owner can review recovery after restart without a live workcell", async () => {
  const fixture = await recoveryFixture()
  fixture.js(`{
    const view=window.__fixture.state.workcell.commissioning;
    view.status.trial.phase='RUNNING';view.status.trial.stopStatus='STOP_UNCONFIRMED';
    view.message='The previous Node session is unavailable.';
    const owner=window.__fixture.state.activeCommissioning[0];
    owner.statusUnavailable=true;owner.recoveryView=view;
    window.__fixture.emit({workcell:null});
  }`)
  await settle()
  expect(fixture.window.document.querySelector("[data-ps-commissioning-trial]")?.textContent).toContain("Running")
  expect(fixture.window.document.querySelector("[data-ps-recovery-review]")?.textContent).toContain(
    "Review interrupted trial",
  )
  expect(fixture.js("document.querySelector('[data-ps-commissioning-refresh]').disabled")).toBe(true)
  fixture.js("document.querySelector('[data-ps-recovery-review]').click()")
  await settle()
  expect(fixture.window.document.body.textContent).toContain("The previous Node session is unavailable.")
  expect(fixture.js("window.__fixture.calls")).toEqual([])
  fixture.js("document.querySelector('[data-ps-recovery-inspect]').click()")
  await settle()
  expect(fixture.js("window.__fixture.calls.map(x=>x.type)")).toEqual(["workcell.commissioning.recoveryInspect"])
  expect(fixture.window.document.querySelector('[data-ps-stop="commissioning:project-a:trial-a"]')).not.toBeNull()
})
