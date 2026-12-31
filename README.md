# House Energy Card

A Home Assistant dashboard card for a house with roof solar, a FoxESS hybrid inverter, an EP12 battery and a smart meter. An animated picture of the house shows power moving from the panels to the inverter on the garage door, and on to the house, the battery and the grid. Underneath are the battery level and state, today's cost, and a three-day Solcast solar forecast.

![The card on a sunny day](images/day.png)

<details>
<summary>Night and phone views</summary>

![Night](images/night.png)

![Phone](images/phone.png)

</details>

The screenshots use made-up readings.

## Features

- Animated cables from the panels, grid and battery to the inverter, coloured by where the power comes from: yellow for solar, green for the battery, red for the grid. Export runs back out along the drive. Glowing pulses travel along each live cable, faster as more power flows
- Headline in plain words, such as "Exporting 900 W", "Running on battery" or "Battery low at 12%"
- The EP12's LEDs and gauge show the charge level, and the inverter's screen and LEDs show when it is working
- Sky follows the sun, and the weather if you pick a weather entity. The front windows follow your real lights (brighter for higher brightness), or light up after dark if no lights are linked. Ten downlights under the canopy can follow an outdoor light too
- Battery bar with low and reserve marks, and an estimate of the time until the reserve or until full
- Live solar, house, battery and grid readings on the picture, with today's kWh
- Two boxes underneath: the energy stored in the battery (with how much is usable above the reserve, and its temperature), and today's cost from Predbat with the energy imported and exported
- Solar forecast for today, tomorrow and the day after from Solcast, on one shared scale with small kW labels, with the likely range and a "now" line on today
- A **Plan** pill in the heading opens the Predbat plan: your own pop-up (set `plan_navigation_path`, such as `#predbat` for a Bubble Card pop-up), or a built-in one using [Predbat Plan Card](https://github.com/sargeantpepper/predbatcustomcard) if it is installed, otherwise Home Assistant's own pop-up for `predbat.plan_html`
- Tap any reading to open its sensor
- Visual editor, phone layout, and no animation when off screen or when the device asks for reduced motion

## What it was made for

| Part | Device | Integration |
| --- | --- | --- |
| Solar, inverter, battery | FoxESS hybrid inverter with an EP12 battery (11.52 kWh), 5 kW of panels | FoxESS Modbus |
| Grid | Smart meter, read by a Glow display | Glow (Hildebrand) |
| Cost today | Predbat | Predbat |
| Forecast | Solcast | Solcast PV Forecast |

Other hardware works too: pick your own sensors in the editor.

## Install

### HACS

1. HACS → ⋮ → **Custom repositories**
2. Add `https://github.com/sargeantpepper/houseenergycustomcard` with type **Dashboard**
3. Download **House Energy Card**, then hard-refresh the browser

### Manual

1. Copy `no11-energy-card.js` to `/config/www/`
2. Add a dashboard resource: `/local/no11-energy-card.js?v=1.8.0`, type **JavaScript module**
3. Hard-refresh the browser. Change `?v=` each time you update the file

## Set up

Add **No. 11 Energy Card** from the card picker, then pick your sensors in the editor. The defaults are the sensors of the house it was made for, so with those `type:` on its own is enough:

```yaml
type: custom:no11-energy-card
solar_power: sensor.foxess_modbus_pv_power
grid_power: sensor.my_meter_power
battery_power: sensor.battery_net_power
battery_level: sensor.battery_soc
load_power: sensor.load_power
weather: weather.home
```

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `title` | `Home energy` | Small title at the top |
| `show_plan` | `true` | Show the Plan pill |
| `plan_entity` | `predbat.plan_html` | The pill shows only while this entity exists |
| `plan_navigation_path` | | Where the pill goes instead of the built-in pop-up, such as `#predbat` (Bubble Card) or `/energy/plan` |
| `plan_tap_action` | | Any Home Assistant action for the pill, such as `fire-dom-event` for browser_mod (YAML only) |
| `plan_card` | `type: custom:predbat-plan-card` | Card shown in the built-in pop-up, with any of its own options (YAML only) |
| `solar_power` | `sensor.foxess_modbus_pv_power` | Solar power, W or kW |
| `load_power` | `sensor.load_power` | House power |
| `grid_power` | Glow meter power | Grid power, positive while importing |
| `battery_power` | `sensor.battery_net_power` | Battery power, positive while charging |
| `battery_level` | `sensor.battery_soc` | Battery charge level, % |
| `weather` | `weather.forecast_home_2` | Weather entity, for the sky |
| `solar_today` | `sensor.solar_energy_today` | Solar energy today, shown on the picture |
| `load_today` | | House energy today, shown on the picture |
| `grid_import_today` | Glow import today | Energy imported today |
| `grid_export_today` | | Energy exported today |
| `cost_today` | `predbat.cost_today` | Today's cost in pence, net of export. A sensor in pounds also works |
| `export_value_today` | | What export has earned today, pence or pounds |
| `battery_temp` | | Battery temperature |
| `loads` | `[]` | Extra sensors, switches or lights to list underneath |
| `light_upstairs_left`, `light_upstairs_right`, `light_bay`, `light_entrance` | | Lights (or switches) behind each front window. The window glows while any is on. Empty = it lights up after dark |
| `downlights` | | Light(s) for the ten downlights under the canopy |
| `show_forecast` | `true` | Show the Solcast forecast |
| `forecast_today` | `sensor.solcast_pv_forecast_forecast_today` | Solcast sensor for today |
| `forecast_tomorrow` | `sensor.solcast_pv_forecast_forecast_tomorrow` | Solcast sensor for tomorrow |
| `forecast_day3` | `sensor.solcast_pv_forecast_forecast_day_3` | Solcast sensor for the day after |
| `low_soc` | `15` | Low battery level, % |
| `min_soc` | `10` | Battery reserve, %. Time left runs down to this |
| `battery_capacity` | `11.52` | Battery capacity, kWh |
| `solar_peak` | `5000` | Panel size in W. `0` hides the percentage |
| `flow_min` | `30` | Flows below this many W are not drawn |
| `battery_invert` | `false` | Swap battery charging and discharging |
| `grid_invert` | `false` | Swap grid import and export |
| `animate` | `true` | Animate the picture |
| `background_opacity` | `100` | Card background, % |
| `glass_background` | `false` | Frosted glass background |
| `card_background` | | Background colour, such as `#1c1c1c` |

## Good to know

- Positive battery power is taken as charging, and positive grid power as importing. If yours are the other way round, turn on `battery_invert` or `grid_invert`.
- Time left is worked out from the charge level, `battery_capacity` and battery power, so it is an estimate.
- The forecast reads each Solcast sensor's total and its `detailedForecast` attribute (half-hourly), and hides itself if none of the sensors is found.
- A negative cost means export earned more than import cost, and shows as "earned today".
