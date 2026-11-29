import { useEffect, useMemo, useState } from "react"
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Columns2,
  Copy,
  ExternalLink,
  Info,
  Plane,
  Plus,
  TrainFront,
  X,
} from "lucide-react"

import timetableData from "@/data/timetable.json"
import { isValidGoogleAccount, loadGoogleAccount, saveGoogleAccount, withGoogleAccount } from "@/lib/googleAccount"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type StationId = "ebetsu" | "sapporo" | "shin_sapporo" | "obihiro" | "kushiro"
type Direction = "eastbound" | "westbound"
type SeatClass = "reserved" | "green"
type SeatPosition = "window" | "aisle" | "either"
type TripType = "roundtrip" | "oneway"
type ServicePeriod = "ALL" | "AM" | "PM"

type Stop = {
  station: StationId
  label: string
  arrival: string | null
  departure: string | null
}

type Service = {
  id: string
  name: "おおぞら" | "とかち"
  number: number
  direction: Direction
  stops: Stop[]
}

type Timetable = {
  metadata: {
    effectiveFrom: string
    checkedAt: string
    officialSearchUrl: string
    operationInfoUrl: string
    sourceNote: string
  }
  services: Service[]
}

type Preference = {
  seatClass: SeatClass
  seatPosition: SeatPosition
}

type LegSelection = {
  period: ServicePeriod
  serviceId: string
  preference: Preference
}

const timetable = timetableData as Timetable
const stationLabels: Record<StationId, string> = {
  ebetsu: "江別",
  sapporo: "札幌",
  shin_sapporo: "新札幌",
  obihiro: "帯広",
  kushiro: "釧路",
}
// 江別は特急の停車駅ではない。JRで札幌まで乗り、札幌で特急に乗り換える乗車駅として扱う
const homeStations: StationId[] = ["ebetsu", "sapporo", "shin_sapporo"]
const transferStations: Partial<Record<StationId, StationId>> = { ebetsu: "sapporo" }
const easternStations: StationId[] = ["obihiro", "kushiro"]
const defaultPreference: Preference = { seatClass: "reserved", seatPosition: "window" }

// 航空券ツール(flight-request-tool)と体裁を揃えるための共通クラス
const dateInputClass =
  "border-input bg-transparent box-border flex h-7 w-full min-w-0 rounded-md border px-2 py-1 text-sm shadow-xs lg:text-[1.09375rem] [&::-webkit-calendar-picker-indicator]:ml-auto [&::-webkit-calendar-picker-indicator]:mr-0"
const secondaryActionButtonClass = "h-7 w-[10.625rem] gap-1.5 active:bg-muted lg:w-[12.25rem] lg:text-[0.9375rem]"

function dateForInput(offsetDays = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function formatDateJp(value: string) {
  if (!value) return "日付未選択"
  const date = new Date(`${value}T00:00:00`)
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date)
}

function formatMetadataDate(value: string) {
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$1年$2月$3日")
}

// 特急の時刻を引くときに使う駅(江別→札幌のように、特急に乗り換える駅へ読み替える)
function trainStation(station: StationId): StationId {
  return transferStations[station] ?? station
}

function needsTransfer(origin: StationId, destination: StationId) {
  return trainStation(origin) !== origin || trainStation(destination) !== destination
}

function getStop(service: Service, station: StationId) {
  const target = trainStation(station)
  return service.stops.find((stop) => stop.station === target)
}

function departureAt(service: Service, station: StationId) {
  const stop = getStop(service, station)
  return stop?.departure ?? stop?.arrival ?? null
}

function arrivalAt(service: Service, station: StationId) {
  const stop = getStop(service, station)
  return stop?.arrival ?? stop?.departure ?? null
}

function servicesFor(origin: StationId, destination: StationId) {
  const direction: Direction = homeStations.includes(origin) ? "eastbound" : "westbound"
  return timetable.services
    .filter((service) => service.direction === direction)
    .filter((service) => departureAt(service, origin) && arrivalAt(service, destination))
    .sort((left, right) => departureAt(left, origin)!.localeCompare(departureAt(right, origin)!))
}

function serviceLabel(service: Service, origin: StationId, destination: StationId) {
  return `${departureAt(service, origin)}発 → ${arrivalAt(service, destination)}着　${service.name}${service.number}号`
}

function servicesForPeriod(services: Service[], period: ServicePeriod, origin: StationId) {
  if (period === "ALL") return services
  return services.filter((service) => {
    const hour = Number(departureAt(service, origin)?.slice(0, 2))
    return period === "AM" ? hour < 12 : hour >= 12
  })
}

function preferenceLabel(preference: Preference) {
  const seatClass = preference.seatClass === "reserved" ? "指定席" : "グリーン車"
  const positions: Record<SeatPosition, string> = {
    window: "窓側",
    aisle: "通路側",
    either: "どちらでも可",
  }
  return `${seatClass}・${positions[preference.seatPosition]}`
}

// 江別など特急の停車駅でない駅を使う場合の乗車券の説明(なければ空文字)
function ticketNote(origin: StationId, destination: StationId) {
  if (!needsTransfer(origin, destination)) return ""
  return `乗車券: ${stationLabels[origin]}→${stationLabels[destination]}(札幌で特急に乗り換え)\n`
}

function toCalendarDate(date: string, time: string) {
  return `${date.replaceAll("-", "")}T${time.replace(":", "")}00`
}

function buildGoogleCalendarUrl(
  date: string,
  service: Service,
  origin: StationId,
  destination: StationId,
  preference: Preference,
  account: string,
) {
  const title = `特急${service.name}${service.number}号 ${stationLabels[trainStation(origin)]}→${stationLabels[trainStation(destination)]}`
  const details = `乗車券・特急券\n${ticketNote(origin, destination)}${preferenceLabel(preference)}`
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${toCalendarDate(date, departureAt(service, origin)!)}/${toCalendarDate(date, arrivalAt(service, destination)!)}`,
    details,
    location: `${stationLabels[trainStation(origin)]}駅`,
    ctz: "Asia/Tokyo",
  })
  return withGoogleAccount(`https://calendar.google.com/calendar/render?${params.toString()}`, account)
}

function escapeIcs(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n")
}

function foldIcsLine(line: string) {
  const encoder = new TextEncoder()
  const parts: string[] = []
  let current = ""
  for (const character of line) {
    const next = current + character
    const limit = parts.length === 0 ? 75 : 74
    if (encoder.encode(next).length > limit) {
      parts.push(current)
      current = character
    } else current = next
  }
  parts.push(current)
  return parts.join("\r\n ")
}

function buildIcs(
  events: Array<{
    date: string
    service: Service
    origin: StationId
    destination: StationId
    preference: Preference
  }>,
) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//train-request-tool//JA", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"]
  for (const event of events) {
    const title = `特急${event.service.name}${event.service.number}号 ${stationLabels[trainStation(event.origin)]}→${stationLabels[trainStation(event.destination)]}`
    lines.push(
      "BEGIN:VEVENT",
      `UID:${crypto.randomUUID()}@train-request-tool`,
      `DTSTAMP:${now}`,
      `DTSTART;TZID=Asia/Tokyo:${toCalendarDate(event.date, departureAt(event.service, event.origin)!)}`,
      `DTEND;TZID=Asia/Tokyo:${toCalendarDate(event.date, arrivalAt(event.service, event.destination)!)}`,
      `SUMMARY:${escapeIcs(title)}`,
      `DESCRIPTION:${escapeIcs(`乗車券・特急券\n${ticketNote(event.origin, event.destination)}${preferenceLabel(event.preference)}`)}`,
      `LOCATION:${escapeIcs(`${stationLabels[trainStation(event.origin)]}駅`)}`,
      "END:VEVENT",
    )
  }
  lines.push("END:VCALENDAR")
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`
}

function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

function StationSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: StationId
  options: StationId[]
  onChange: (value: StationId) => void
}) {
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <Label htmlFor={id} className="text-xs lg:text-[0.9375rem]">{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as StationId)}>
        <SelectTrigger id={id} className="w-full min-w-0 lg:text-[1.09375rem]" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((station) => <SelectItem key={station} value={station}>{stationLabels[station]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

function LegEditor({
  id,
  title,
  date,
  origin,
  destination,
  services,
  selection,
  onSelectionChange,
}: {
  id: string
  title: string
  date: string
  origin: StationId
  destination: StationId
  services: Service[]
  selection: LegSelection
  onSelectionChange: (value: LegSelection) => void
}) {
  const displayedServices = servicesForPeriod(services, selection.period, origin)
  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-semibold lg:text-[1.09375rem]">{title}</p>
        <span className="text-muted-foreground text-xs lg:text-[0.9375rem]">
          {formatDateJp(date)} {stationLabels[origin]} → {stationLabels[destination]}
        </span>
      </div>
      {needsTransfer(origin, destination) && (
        <p className="text-muted-foreground text-xs lg:text-[0.9375rem]">
          江別〜札幌はJRで移動し、札幌で特急に乗り換えます（下の時刻は特急の札幌発着）
        </p>
      )}
      <div className="flex gap-2">
        {(["ALL", "AM", "PM"] as const).map((period) => (
          <Button
            key={period}
            type="button"
            size="sm"
            className="lg:text-base"
            variant={selection.period === period ? "default" : "outline"}
            onClick={() => {
              const nextServices = servicesForPeriod(services, period, origin)
              onSelectionChange({
                ...selection,
                period,
                serviceId: nextServices.some((service) => service.id === selection.serviceId)
                  ? selection.serviceId
                  : nextServices[0]?.id ?? "",
              })
            }}
          >
            {period === "ALL" ? "すべて" : period === "AM" ? "午前" : "午後"}
          </Button>
        ))}
      </div>
      <div>
        <Select value={selection.serviceId} onValueChange={(serviceId) => onSelectionChange({ ...selection, serviceId })}>
          <SelectTrigger id={`${id}-service`} className="w-full min-w-0 lg:text-[1.09375rem]" size="sm"><SelectValue placeholder="列車を選択" /></SelectTrigger>
          <SelectContent>
            {displayedServices.map((service) => <SelectItem key={service.id} value={service.id}>{serviceLabel(service, origin, destination)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-class`} className="text-xs lg:text-[0.9375rem]">座席種別</Label>
          <Select value={selection.preference.seatClass} onValueChange={(seatClass) => onSelectionChange({ ...selection, preference: { ...selection.preference, seatClass: seatClass as SeatClass } })}>
            <SelectTrigger id={`${id}-class`} className="w-full min-w-0 lg:text-[1.09375rem]" size="sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="reserved">指定席</SelectItem>
              <SelectItem value="green">グリーン車</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-position`} className="text-xs lg:text-[0.9375rem]">座席位置</Label>
          <Select value={selection.preference.seatPosition} onValueChange={(seatPosition) => onSelectionChange({ ...selection, preference: { ...selection.preference, seatPosition: seatPosition as SeatPosition } })}>
            <SelectTrigger id={`${id}-position`} className="w-full min-w-0 lg:text-[1.09375rem]" size="sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="window">窓側</SelectItem>
              <SelectItem value="aisle">通路側</SelectItem>
              <SelectItem value="either">どちらでもよい</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  )
}

// 比較ページ(/flight-request-tool/compare/)のiframe内では交通手段の切替ナビを隠す(?embed=1)
const isEmbedded = new URLSearchParams(window.location.search).get("embed") === "1"

export default function App() {
  const [tripType, setTripType] = useState<TripType>("roundtrip")
  const [outboundOrigin, setOutboundOrigin] = useState<StationId>("sapporo")
  const [outboundDestination, setOutboundDestination] = useState<StationId>("obihiro")
  const [inboundStations, setInboundStations] = useState<{ origin: StationId; destination: StationId } | null>(null)
  const [departureDate, setDepartureDate] = useState(dateForInput())
  const [returnDate, setReturnDate] = useState(dateForInput(1))
  const [outbound, setOutbound] = useState<LegSelection>({ period: "AM", serviceId: "", preference: { ...defaultPreference } })
  const [inbound, setInbound] = useState<LegSelection>({ period: "PM", serviceId: "", preference: { ...defaultPreference } })
  const [copied, setCopied] = useState(false)
  const [showCalendarPanel, setShowCalendarPanel] = useState(false)
  const [googleAccount, setGoogleAccount] = useState(loadGoogleAccount)

  const inboundOrigin = inboundStations?.origin ?? outboundDestination
  const inboundDestination = inboundStations?.destination ?? outboundOrigin
  const outboundServices = useMemo(() => servicesFor(outboundOrigin, outboundDestination), [outboundOrigin, outboundDestination])
  const inboundServices = useMemo(() => servicesFor(inboundOrigin, inboundDestination), [inboundOrigin, inboundDestination])

  useEffect(() => {
    setOutbound((current) => servicesForPeriod(outboundServices, current.period, outboundOrigin).some((service) => service.id === current.serviceId)
      ? current
      : { ...current, serviceId: servicesForPeriod(outboundServices, current.period, outboundOrigin)[0]?.id ?? "" })
  }, [outboundServices, outboundOrigin])
  useEffect(() => {
    setInbound((current) => servicesForPeriod(inboundServices, current.period, inboundOrigin).some((service) => service.id === current.serviceId)
      ? current
      : { ...current, serviceId: servicesForPeriod(inboundServices, current.period, inboundOrigin)[0]?.id ?? "" })
  }, [inboundServices, inboundOrigin])

  const message = useMemo(() => {
    const lines = ["お疲れ様です。", "以下のJR乗車券・特急券の手配をお願いします。", ""]
    const appendLeg = (title: string, date: string, origin: StationId, destination: StationId, selection: LegSelection, services: Service[]) => {
      const service = services.find((candidate) => candidate.id === selection.serviceId)
      const transfer = needsTransfer(origin, destination)
      lines.push(`【${title}】`, formatDateJp(date))
      if (transfer) lines.push(`乗車券：${stationLabels[origin]} → ${stationLabels[destination]}（札幌で特急に乗り換え）`)
      if (service) {
        lines.push(`${transfer ? "特急券：" : ""}${stationLabels[trainStation(origin)]} ${departureAt(service, origin)}発 → ${stationLabels[trainStation(destination)]} ${arrivalAt(service, destination)}着`)
        lines.push(`特急${service.name}${service.number}号`, preferenceLabel(selection.preference))
      } else lines.push("列車未選択")
    }
    appendLeg(tripType === "roundtrip" ? "往路" : "片道", departureDate, outboundOrigin, outboundDestination, outbound, outboundServices)
    if (tripType === "roundtrip") {
      lines.push("")
      appendLeg("復路", returnDate, inboundOrigin, inboundDestination, inbound, inboundServices)
    }
    return lines.join("\n")
  }, [tripType, departureDate, returnDate, outboundOrigin, outboundDestination, inboundOrigin, inboundDestination, outbound, inbound, outboundServices, inboundServices])

  const selectedEvents = useMemo(() => {
    const events: Array<{ label: string; date: string; service: Service; origin: StationId; destination: StationId; preference: Preference }> = []
    const outboundService = outboundServices.find((service) => service.id === outbound.serviceId)
    if (outboundService) events.push({ label: tripType === "roundtrip" ? "往路" : "片道", date: departureDate, service: outboundService, origin: outboundOrigin, destination: outboundDestination, preference: outbound.preference })
    const inboundService = inboundServices.find((service) => service.id === inbound.serviceId)
    if (tripType === "roundtrip" && inboundService) events.push({ label: "復路", date: returnDate, service: inboundService, origin: inboundOrigin, destination: inboundDestination, preference: inbound.preference })
    return events
  }, [tripType, departureDate, returnDate, outboundOrigin, outboundDestination, inboundOrigin, inboundDestination, outbound, inbound, outboundServices, inboundServices])

  async function copyMessage() {
    await navigator.clipboard.writeText(message)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  // 「カレンダーに登録」はGoogleカレンダーの登録パネルを開閉する。
  // Googleカレンダーは登録先アカウントを指定でき、会社の端末でも使いやすいため全端末で
  // これを基本にする。往復は2件になるので、タブの自動起動(ブロックされやすい)は使わず
  // 1件ずつリンクで開く。
  function addToCalendar() {
    if (selectedEvents.length === 0) return
    setShowCalendarPanel((current) => !current)
  }

  // 予備: iPhone/Mac標準のカレンダーなどGoogle以外へ取り込みたい場合の.ics
  function downloadIcs() {
    if (selectedEvents.length === 0) return
    const blob = new Blob([buildIcs(selectedEvents)], { type: "text/calendar;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    // iOSはdownload属性を付けずBlob URLへ遷移するとカレンダー追加画面が開く
    if (isIos()) window.location.href = url
    else {
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = "jr-trip.ics"
      anchor.click()
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  function changeGoogleAccount(value: string) {
    setGoogleAccount(value)
    saveGoogleAccount(value)
  }

  const accountInvalid = googleAccount.trim() !== "" && !isValidGoogleAccount(googleAccount)
  // PC用とモバイル用で2か所に置くため、入力欄のidが重複しないよう接尾辞を受け取る
  const renderCalendarPanel = (idSuffix: string) => showCalendarPanel ? (
    <div className="border-border bg-muted/40 mt-3 rounded-md border p-2 text-xs lg:text-sm">
      <div className="mb-2 space-y-1">
        <Label htmlFor={`google-account-${idSuffix}`} className="text-xs lg:text-sm">登録先のGoogleアカウント（メールアドレス）</Label>
        <input
          id={`google-account-${idSuffix}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="example@gmail.com"
          value={googleAccount}
          onChange={(event) => changeGoogleAccount(event.target.value)}
          className="border-input bg-background box-border flex h-7 w-full min-w-0 rounded-md border px-2 py-1 text-sm shadow-xs lg:text-[1.09375rem]"
        />
        <p className={accountInvalid ? "text-destructive" : "text-muted-foreground"}>
          {accountInvalid ? "メールアドレスの形式を確認してください。" : "この端末のブラウザにだけ保存されます。未入力なら標準のアカウントに登録されます。"}
        </p>
      </div>
      <p className="text-muted-foreground mb-1.5">Googleカレンダーは1件ずつ登録してください。</p>
      <div className="grid gap-1.5">
        {selectedEvents.map((event) => (
          <a
            key={`${event.label}-${event.service.id}-${event.date}`}
            href={buildGoogleCalendarUrl(event.date, event.service, event.origin, event.destination, event.preference, googleAccount)}
            target="_blank"
            rel="noreferrer"
            className="border-border bg-background active:bg-muted inline-flex items-center justify-between gap-2 rounded-md border px-2 py-1.5"
          >
            <span className="min-w-0 truncate">
              {event.label}：特急{event.service.name}{event.service.number}号（{departureAt(event.service, event.origin)}→{arrivalAt(event.service, event.destination)}）
            </span>
            <ExternalLink className="size-3.5 shrink-0" />
          </a>
        ))}
      </div>
      <button type="button" className="text-muted-foreground mt-2 underline underline-offset-2" onClick={downloadIcs}>
        標準のカレンダー用(.ics)で保存
      </button>
    </div>
  ) : null

  const actionButtons = (
    <>
      <Button type="button" size="sm" className="flex-1 gap-1.5 lg:text-[1.09375rem]" onClick={copyMessage}>
        {copied ? <Check /> : <Copy />}
        {copied ? "コピーしました" : "メッセージをコピー"}
      </Button>
      <Button type="button" variant="outline" size="sm" className="gap-1.5 active:bg-muted lg:text-[1.09375rem]" disabled={selectedEvents.length === 0} onClick={addToCalendar}>
        <CalendarPlus />
        カレンダーに登録
      </Button>
    </>
  )

  return (
    <div className="bg-background min-h-svh">
      <div className={`mx-auto space-y-3 p-3 pb-20 lg:max-w-[70rem] lg:grid lg:grid-cols-2 lg:items-stretch lg:gap-4 lg:space-y-0 lg:pb-3 ${isEmbedded ? "max-w-2xl" : "max-w-md"}`}>
        <header className="text-center lg:col-span-2">
          <h1 className="inline-flex items-center justify-center gap-1.5 text-base font-bold lg:text-xl">
            <TrainFront className="size-4 lg:size-5" />
            JR特急券予約依頼メッセージ作成
          </h1>
          {!isEmbedded && (
            <nav
              aria-label="交通手段の切り替え"
              className="bg-muted mx-auto mt-3 grid max-w-sm grid-cols-2 rounded-lg p-1 lg:max-w-lg lg:grid-cols-3"
            >
              <a
                href="https://gp-0ga.github.io/flight-request-tool/"
                className="text-muted-foreground hover:text-foreground flex h-9 items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors lg:text-base"
              >
                <Plane className="size-4" />
                航空券
              </a>
              <span
                aria-current="page"
                className="bg-background flex h-9 items-center justify-center gap-2 rounded-md text-sm font-semibold shadow-sm lg:text-base"
              >
                <TrainFront className="size-4" />
                JR特急券
              </span>
              <a
                href="https://gp-0ga.github.io/flight-request-tool/compare/"
                className="text-muted-foreground hover:text-foreground hidden h-9 items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors lg:flex lg:text-base"
              >
                <Columns2 className="size-4" />
                並べて比較
              </a>
            </nav>
          )}
        </header>

        <div className="border-foreground/20 bg-muted/40 rounded-md border px-3 py-2 text-xs leading-none lg:col-span-2 lg:text-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-1.5">
              <Info className="size-3.5 shrink-0 lg:size-4" />
              <span className="truncate">ダイヤ確認日：{formatMetadataDate(timetable.metadata.checkedAt)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:justify-end">
              <a href={timetable.metadata.officialSearchUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2">公式時刻検索<ExternalLink className="size-3" /></a>
              <a href={timetable.metadata.operationInfoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2">運行情報<ExternalLink className="size-3" /></a>
            </div>
          </div>
        </div>

        <Card className="gap-3 py-3">
          <CardContent className="space-y-3 px-3">
            <div className="flex gap-2">
              <Button type="button" className="flex-1 lg:text-base" size="sm" variant={tripType === "roundtrip" ? "default" : "outline"} onClick={() => setTripType("roundtrip")}>往復</Button>
              <Button type="button" className="flex-1 lg:text-base" size="sm" variant={tripType === "oneway" ? "default" : "outline"} onClick={() => setTripType("oneway")}>片道</Button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="departure-date" className="text-xs lg:text-[0.9375rem]">出発日</Label>
                <input id="departure-date" type="date" value={departureDate} onChange={(event) => setDepartureDate(event.target.value)} className={dateInputClass} />
              </div>
              {tripType === "roundtrip" && (
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="return-date" className="text-xs lg:text-[0.9375rem]">帰着日</Label>
                  <input id="return-date" type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} className={dateInputClass} />
                </div>
              )}
            </div>

            <div className="flex min-w-0 items-end gap-2">
              <StationSelect id="outbound-origin" label="乗車駅" value={outboundOrigin} options={homeStations} onChange={setOutboundOrigin} />
              <ArrowRight className="mb-1 size-5 shrink-0 text-muted-foreground" />
              <StationSelect id="outbound-destination" label="降車駅" value={outboundDestination} options={easternStations} onChange={setOutboundDestination} />
            </div>

            <section className="space-y-3 border-t pt-3">
              <LegEditor id="outbound" title="往路" date={departureDate} origin={outboundOrigin} destination={outboundDestination} services={outboundServices} selection={outbound} onSelectionChange={setOutbound} />
            </section>

            {tripType === "roundtrip" && (
              <section className="space-y-3 border-t pt-3">
                {inboundStations ? (
                  <div className="rounded-lg border bg-muted/30 p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-medium">帰りの駅を個別に選択</span>
                      <Button type="button" variant="ghost" size="icon-sm" onClick={() => setInboundStations(null)} aria-label="帰りの駅の個別設定を解除"><X /></Button>
                    </div>
                    <div className="flex min-w-0 items-end gap-2">
                      <StationSelect id="inbound-origin" label="復路の乗車駅" value={inboundStations.origin} options={easternStations} onChange={(origin) => setInboundStations({ ...inboundStations, origin })} />
                      <ArrowRight className="mb-2.5 size-5 shrink-0 text-muted-foreground" />
                      <StationSelect id="inbound-destination" label="復路の降車駅" value={inboundStations.destination} options={homeStations} onChange={(destination) => setInboundStations({ ...inboundStations, destination })} />
                    </div>
                  </div>
                ) : (
                  <Button type="button" variant="outline" size="sm" className={secondaryActionButtonClass} onClick={() => setInboundStations({ origin: outboundDestination, destination: outboundOrigin })}>
                    <Plus />帰りの駅を個別に変更
                  </Button>
                )}
                <LegEditor id="inbound" title="復路" date={returnDate} origin={inboundOrigin} destination={inboundDestination} services={inboundServices} selection={inbound} onSelectionChange={setInbound} />
              </section>
            )}
          </CardContent>
        </Card>

        <Card className="gap-2 py-3 lg:flex lg:h-full lg:flex-col">
          <CardHeader className="px-3"><CardTitle className="text-sm lg:text-[1.09375rem]">メッセージプレビュー</CardTitle></CardHeader>
          <CardContent className="px-3 lg:flex lg:flex-1 lg:flex-col">
            <pre className="bg-muted whitespace-pre-wrap rounded-md p-2 text-sm lg:flex-1 lg:text-[1.09375rem]">{message}</pre>
            <p className="mt-3 text-xs text-muted-foreground lg:text-[0.9375rem]">ご乗車前に、JR北海道公式サイトで最新の時刻・運行情報をご確認ください。</p>
            <div className="mt-3 hidden gap-2 lg:flex">{actionButtons}</div>
            <div className="hidden lg:block">{renderCalendarPanel("desktop")}</div>
          </CardContent>
        </Card>
      </div>

      <div className="bg-background/95 fixed inset-x-0 bottom-0 border-t p-2 backdrop-blur lg:hidden">
        <div className="mx-auto max-w-md">{renderCalendarPanel("mobile")}</div>
        <div className="mx-auto flex max-w-md gap-2">{actionButtons}</div>
      </div>
    </div>
  )
}
