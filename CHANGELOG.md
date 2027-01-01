# Changelog

All notable changes to X-Dispatch are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **AI assistants connect with one click and do more.** Add Claude Desktop, Cursor, VS Code or LM Studio from Settings, then ask who is flying on VATSIM or IVAO, where the weather is bad, where to fly, how much fuel to load, or to switch add-on profile.

## [2.35.0] - 2027-01-01

### Added

- **QNH when you rest the cursor on an airport on the map.** With X-Plane connected it also shows the course and distance from your aircraft.
- **Hide aircraft made for an older X-Plane.** A new button beside the favourites star in Flight Setup leaves them out of the list.

### Changed

- **SIDs in the airport card now open by runway and STARs by transition, instead of one long list.** Click a runway or a transition to see what it leads to.

### Fixed

- **An add-on with two dots in a row in its folder name no longer says "folder not found".** Such a scenery pack, aircraft, livery, plugin or script could not be switched, moved, renamed or deleted.
- **No more error box when Discord is closed while X-Dispatch is running.**
- **X-Plane no longer refuses a flight with thunderstorm clouds.** Custom weather with a cumulonimbus layer failed to launch.
- **The map no longer breaks when Custom Scenery holds every airport.** With more than about 32,000 add-on airports their pins did not show and the map gave errors; they now show as dots.
- **The map no longer stays half drawn after the graphics driver restarts.** It happened when X-Plane took over the screen or a monitor was switched, and lasted until X-Dispatch was restarted.
- **X-Dispatch no longer closes by itself when opening an add-on airport with very large textures.** On such an airport the heaviest textures are shown smaller, or the building is drawn plain.
- **Parking the aircraft on the ramp in the 3D view no longer leaves parts of it undrawn for a moment.** It happened with the hangar lights on.
- **X-Plane now starts from a Steam install on Linux where nothing happened before.** On some systems the launch said it worked and X-Plane never opened.
- **Liveries in a 7z archive no longer fail to install when a folder inside has a Chinese or accented name.** This happened on Windows.
- **Small airports are no longer listed under a code X-Plane does not accept.** Port McNeill was AT5 and is now CAT5, as in X-Plane, so its procedures load and a saved plan opens in the FMS; the old code still finds it.

## [2.34.0] - 2026-12-31

### Added

- **Windsocks that move with the wind.**
- **More of the airfield in 3D.** Beacon, PAPI and approach lights, radio aerials, fences, baggage carts and parked cars.
- **See the airport from its control tower.** Drag to look around and scroll to zoom, with the current fog and night.
- **A strip board in the tower view.** It lists VATSIM or IVAO arrivals and departures; click one to follow it.
- **Lua scripts and Python plugins have their own tabs in the Add-on Manager.** Scripts kept in a folder of their own are listed too.
- **A mark on scenery that needs the Living Scenery Technology plugin.** It warns when the plugin is missing or off.

### Changed

- **3D airport buildings now load faster, and at once when you go back to an airport you just left.**

### Fixed

- **Terminals, control towers and jet bridge parts no longer missing in 3D.** Seen at Innsbruck, Seattle, Algiers, Nice and Dubai.
- **Grey slabs no longer cover the terminals at some airports.**
- **Airport buildings no longer float above the ground or sink into it.**
- **Airport buildings, ground and 3D traffic no longer disappear when you change the basemap.**
- **Stand markers no longer show through buildings.**
- **Signs on jet bridges no longer flicker.**

## [2.33.0] - 2026-12-28

### Added

- **Aprons, taxi lines and painted signs drawn from an airport's scenery.** Airports that lay their ground in the scenery instead of the airport file showed little or none of it on the map; add-on airports and X-Plane's own now show it.
- **VATSIM and IVAO traffic as 3D aircraft.** With an airport open, every pilot at it and close by shows as its type in its airline's colours, gear down on the ground and moving smoothly between position updates, using the aircraft models your pilot client installed in X-Plane.
- **View a VATSIM or IVAO pilot up close.** The button on a pilot's card, or a double-click on the aircraft, flies the map to it and circles it; drag to look around, scroll to move closer.
- **Airport buildings on the map.** Terminals, hangars, towers, jet bridges and apron lights stand on the map as they look in the sim, for X-Plane's own airports and for add-on airports, with lit windows and lamps after dark; tilt the map to see them, or switch them off under Layers.
- **Runway course and slope in the airport panel.** Each runway end shows its course, and its slope where X-Plane's navigation data has the runway.
- **Helipads drawn on the map.** Each pad shows at its real size with its surface and painted circle; before, only the start marker was there.
- **Flight and Map menus.** Open the planner, Explore, the Logbook or the Add-on Manager with Ctrl+1 to Ctrl+4 (Cmd on Mac), reopen a recent airport, and switch map layers from the menu.
- **Right-click to cut, copy and paste.** It works in every text field, and on any text you have selected.
- **Undo with Ctrl+Z (Cmd+Z on Mac).** It takes back the last change to the taxi route you are drawing, or brings back a plan you just cleared.
- **Drop a flight plan file on the window to open it.**
- **Previous Airport and Next Airport.** Go back to the airport you looked at before, and forward again, from the Flight menu or with Alt+Left and Alt+Right (Cmd+[ and Cmd+] on Mac).
- **Keep X-Dispatch running in the tray on Windows.** Turn it on in Settings, Appearance; closing the window then leaves the app next to the clock.
- **Links and flight plan files open X-Dispatch on Linux.** A link from the website and "Open With" on an .fms file now find the app.
- **Alt or F10 opens the menu on Windows and Linux.**
- **Ctrl and the mouse wheel change the interface size on Windows and Linux.**
- **Your system's Reduce motion and Increase contrast settings are followed.**
- **More to reach from the quick search.** Ctrl+K (Cmd+K on Mac) now also finds the add-on tools (coverage map, profiles, order suggestions, livery finder), every map overlay, the Logbook, Explore and add-on manager tabs, a new SimBrief OFP and the vertical profile.

### Changed

- **ATC coverage tint now fades out when you zoom in to an airport instead of colouring the whole view.** The outline and the label stay.
- **Runways and pavement now have X-Plane's own shades and ground texture instead of flat greys.** Zoom in on an airport to see the grain.
- **Scroll bars on Mac now follow your system setting instead of always showing a thin grey bar.**
- **Cut, Copy, Paste and Undo in the Edit menu are now in your language instead of English.**
- **The aircraft preview's hangar now grows with the aircraft instead of staying one size.** Airliners stand in a hall big enough to step back and see them whole.

### Fixed

- **Satellite map no longer fills with "Map data not yet available" tiles.** Zoomed in past what the imagery has, over sea or a remote place, the map now shows the last sharp level stretched.
- **Asphalt no longer drawn in sand, grass or snow colours.** Airports built with X-Plane 12's newer asphalt shades, such as Tokyo Haneda, were coloured wrongly and left out of the paved filter.
- **The aircraft preview no longer flickers when you stop moving the camera or move a part.** Light, shadows and the background blur now settle once instead of jumping for a few seconds.
- **The aircraft preview no longer stutters while you turn around a large airliner.** The view now keeps up with the mouse.
- **The aircraft preview no longer flickers between blurry and sharp after you stop turning it.** It also stays sharper while you turn.

## [2.32.0] - 2026-12-27

### Added

- **Search in Settings.** Type a few letters in the box above the tabs and jump straight to the setting, also by another name for it, such as "font" for Text size.
- **Quick search for the whole app.** Click the search box or press Ctrl+K (Cmd+K on Mac) to find an airport, an action, a map layer or a setting.
- **Start a plan by typing two airports.** Type "EDDM EDDH" in the search and press Enter.
- **Jump to a position on the map.** Type coordinates such as "48.35 11.78" in the search.
- **Add-on profiles.** Save which scenery, plugins, scripts and aircraft are enabled, and switch between profiles from the Add-on Manager's sidebar.
- **Pick a profile in the Launch dialog.** It is applied just before X-Plane starts, and you are offered your old setup back once X-Plane closes.
- **Only the scenery a flight needs.** With a flight plan loaded, one click keeps the packs along the route and at its airports and disables the rest.
- **Preferences sets.** Keep copies of X-Plane's settings, for example one for VR and one for a monitor, and attach one to a profile.
- **Scenery coverage on the map.** See which tiles your packs cover and where two mesh packs overlap, or pick tiles and keep only their scenery enabled.
- **Scenery pack details.** Size on disk, airports, tiles, missing libraries and the pack's folders in one place.
- **Find scenery by airport code, country or continent.** Type an ICAO code in the scenery search, or pick a region in the filter.
- **Broken scenery links listed.** Shortcuts, links and scenery_packs.ini lines that lead to a missing folder, each with a Remove button.
- **A reason on packs marked "???".** For example unpacked one folder too deep, or an empty folder.
- **Warning on plugins that cannot load on your system.** For example a plugin with Windows and Linux files only, on a Mac.
- **Departure scenery checked in the Launch dialog.** You are told when your scenery for the airport is disabled, misses a library or sits behind another pack.
- **Install scenery on another drive.** Add a folder once in the Install tab and X-Plane loads the packs through a link in Custom Scenery; your last choice is remembered.
- **Move installed scenery to another drive, and back.** Right-click a pack; X-Plane keeps loading it through a link.
- **Rename scenery packs and aircraft folders.** The add-on keeps its note and its place in your profiles.
- **Notes on add-ons.** Write a note, a link and the version you installed on any scenery pack, plugin or aircraft.
- **Order suggestions for scenery.** Packs in the wrong place are listed with the move that fixes each, AutoOrtho and simHeaven X-World layers included.
- **Library names list.** Every library your scenery provides, with the packs behind it.
- **Scenery that only hides other scenery is marked "Exclusions only".**
- **Export the scenery, plugin or aircraft list as a CSV file.**
- **Search liveries across all aircraft.**
- **XPPython3 scripts listed and switched like FlyWithLua's.**
- **Plugins grouped by what they do.** A filter also narrows aircraft and plugins to enabled, disabled or with an update.
- **Log.txt and preferences kept before each launch.** The last 10 logs and 5 preference copies are in X-Plane's Output folder.
- **Loading screen for the 3D view.** A progress bar shows while the aircraft, the scenery outside and the hangar's light are set up, and before and after a tour.
- **Turn with the keyboard in the 3D view.** On foot or in the seat, hold Z or X to turn left or right; Shift turns faster.
- **The 3D view's key hints show the letters of your own keyboard.** On a French keyboard you now read Z Q S D where it said W A S D.

### Changed

- **The 3D view's key hints now sit on a panel at the bottom of the view, instead of plain text over the picture.** They stay readable over a bright apron and in a dark hangar.
- **Rescan now names the add-ons that are new or gone, instead of giving a count.**
- **Deleting scenery now tells you what will be removed, instead of always saying "from disk".** For a linked pack you see whether only the link goes or its folder too.
- **The toolbar's search box now finds actions and settings as well as airports, instead of airports only.** Typing an airport code and pressing Enter works as before.

### Fixed

- **The 3D view no longer comes back in steps of different brightness after a tour.** Your door, lights and ramp are now set again before the picture returns.
- **The hangar and the apron no longer flicker while you move a door or flap slider in the 3D view.**
- **A tour's narration no longer goes missing on some shots.** It happened when the tour was started while the aircraft was still loading.
- **Create OFP no longer fails with only "INVALID_PARAM".** You now read SimBrief's own reason, and an airport SimBrief does not have is marked with a button back to the planner.
- **A SimBrief account with no flight plan no longer gets "a reply the app couldn't read".** Signed in through Navigraph, you are now told there is no plan yet.
- **Updating scenery that Custom Scenery reaches through a Windows shortcut no longer makes a second copy.** The update now goes to the folder the shortcut points to.
- **Deleting scenery listed through a Windows shortcut no longer deletes the folder on the other drive.** Only the shortcut is removed, as with any other link.
- **A clean install over a linked add-on no longer moves it onto the X-Plane drive.** The link stays and the folder it points to is replaced.
- **Disabled aircraft and plugins no longer switched back on by the SkunkCrafts updater.** Disabling one now also pauses its updates, and enabling it resumes them.

## [2.31.0] - 2026-12-26

### Added

- **Landings tab in the Logbook.** Every touchdown drawn on one runway, your touchdown rates over time and your records.
- **Achievements in the Logbook.** 18 medals in bronze, silver and gold for your flights and landings, and one you have earned stays yours even if you delete the flight.

### Changed

- **The Logbook now shows your flights on a map with a table underneath, instead of a list of cards.** Click a flight to see its altitude profile and where it touched down on the runway.
- **The ramp in the 3D preview now looks like a real airport instead of a pile of equipment in front of the aircraft.** Vehicles are parked to the side, with a taxiway, fences and trees around.
- **The 3D preview now uses less memory.** A detailed add-on aircraft takes several hundred megabytes less than before.

### Fixed

- **Tour subtitles no longer cover the picture.** They stay in the black bars, also after you resize the window.
- **The aircraft is no longer blurry on the ramp.** The camera was focusing on the hangar behind it.
- **Plan flight and Explore no longer stay stuck on the new SimBrief OFP page.** They now show the plan or Explore without pressing Back first.
- **Morse code no longer runs past the edge of the navaid card.** It now has its own line, with shorter dashes so the longest idents fit.

## [2.30.0] - 2026-12-22

### Added

- **Park the aircraft on the ramp in the 3D preview.** The ramp button moves it out in front of the hangar, with ground equipment around it.
- **Switch an add-on's own parts on and off in the 3D preview.** The Moving parts card lists what the aircraft can hide, and the Zibo 737 starts as it does in X-Plane, stairs up and no ice.

### Changed

- **Changing livery in the 3D preview now repaints the aircraft in place instead of reloading it.** The arrows and the livery pictures switch the paint at once, and the camera stays where it is.
- **The 3D preview now loads the cockpit and cabin by itself instead of waiting for the switch.** They follow right after the outside, so the tour and the pilot's seat start without a wait.

### Fixed

- **The app no longer closes when you pick a large add-on aircraft.** Its 3D model now reaches the preview in pieces instead of all at once, which ran Windows out of memory on add-ons with big textures.
- **The 3D preview no longer stutters while you turn it.** It draws coarser while the camera moves and sharp again the moment it stops, and the map behind it pauses while the launcher, add-on manager, logbook or SimBrief window is open.
- **Add-on installs no longer crash on a folder name Windows refuses.** A livery folder such as "Qantas < 2016" now installs with `_` in place of the sign.
- **The planner no longer suggests an alternate SimBrief refuses.** It now picks an airport with instrument procedures, not a private strip whose code SimBrief may know as a heliport.

## [2.29.0] - 2026-12-21

### Added

- **Narrated tours of every default aircraft.** Each of X-Plane's own aircraft has its own voice-over, with subtitles in every language.
- **Move the gear, flaps, slats, speedbrakes, reversers and doors in the 3D preview.** Switch on Moving parts under Extras; the panel can be dragged out of the way.
- **See the cockpit and cabin in the 3D preview.** Switch on Cockpit and cabin under Extras, and the windows become see-through.
- **Sit in the cockpit in the 3D preview.** The Cockpit button puts you at the pilot's seat, and W A S D moves you through the cabin.
- **Full-screen 3D preview.** A button at the top right of the view fills the window, and Escape goes back.
- **See weight and balance on the 3D preview.** The Balance button shows each seat, cargo bay and tank with its load, and the centre of gravity against its limits as you move the sliders.
- **Tour your aircraft in the 3D preview.** The Tour button, on the picture or in the 3D view, films it at dawn from nose to tail.
- **Centre of gravity in the weight and balance dialog.** A gauge under the weight chart shows where the centre of gravity sits between its limits.

### Fixed

- **Grey flicker on the MD-82 and other Laminar aircraft in the 3D preview is gone.** A hidden inner shell X-Plane never draws was drawn over the skin.
- **Weight and balance no longer lists tanks that hold no fuel.** The Boeing 737-800 showed sliders for six empty tanks such as Sump Cell and Box Beam.

## [2.28.0] - 2026-12-20

### Added

- **Choose the size of a quick picture.** The camera button offers 1920, 2560 or 3840 pixels, and the picture shows its progress while it is taken.
- **Choose the size and quality of a ray-traced picture.** The camera button offers three sizes and Draft, Standard or Best, and says how long your computer will take before you start.

### Changed

- **A quick picture is now 2560 pixels wide instead of 3840 unless you pick 4K.** It is ready much sooner, most of all with depth of field on.
- **A standard ray-traced picture now follows 256 rays per pixel instead of 128.** It is sharper and takes about twice as long.
- **A ray-traced picture now shows the time left instead of a bar that sits empty.** A spinner runs while the scene and the graphics card are being prepared.

### Fixed

- **Pictures no longer hang outside the hangar at night.** The apron's flashing lamps kept restarting the picture, so it never finished.

## [2.27.0] - 2026-12-19

### Added

- **Create a SimBrief OFP from the planner.** Send to SimBrief turns the planner into a SimBrief pane: sign in with Navigraph, pick SimBrief's aircraft and airframe, set the load, and the OFP's route is drawn on the map as soon as it is made.
- **Callsign, fuel policy and briefing options for a SimBrief OFP.** Contingency, reserve, extra fuel, taxi times, OFP layout, maps and NOTAMs are under More options.
- **Recent SimBrief flight plans.** Signed in to Navigraph, the SimBrief window's Recent flight plans menu opens any of your recent OFPs.
- **Recalculate takeoff and landing in the SimBrief Performance tab.** Change the runway, weight, flaps or surface and SimBrief gives the V-speeds, the configuration and how much of the runway it takes, with the latest METAR.
- **Import your latest SimBrief OFP without a Pilot ID.** Signed in to Navigraph, the import uses your account.
- **Walk out onto the apron in the 3D preview, with a hand torch.** With the hangar door open, Walk around goes out among the parked aircraft; F lights a torch and scrolling zooms.
- **The apron at night in the 3D preview.** Floodlight masts, the beacon, taxi lights and lit lamp faces shine as X-Plane defines them, with the moon in its real place and phase.
- **Fog and haze in the 3D preview.** The sky and the apron fade as far as the chosen weather's visibility lets you see.
- **Ground equipment in the 3D preview.** Stairs, a tug and a boom lift in the hangar; loaders, carts and trucks outside, from X-Plane's own scenery.
- **Set the field of view in the 3D preview.** A slider under Extras; Auto keeps the whole aircraft in view.

### Changed

- **Opening a .fms file is now a button in the planner's header instead of an entry in the Flight Plan menu.** The menu keeps Plan a flight and the two SimBrief entries, New OFP and Import an OFP.
- **The 3D preview now opens from a View in 3D button on the aircraft picture instead of a small Picture / 3D switch, and almost at once instead of after three seconds or more.**
- **The 3D preview now lights the scene at real light levels instead of boosted ones.** Daylight, lamps and aircraft lights have their real brightness, light bounces round the hall, and each hangar lamp throws its own shadow.
- **The 3D preview's brightness is now set by the light on the aircraft instead of by the whole picture.** White aircraft look white, dark ones dark, and zooming no longer changes it.
- **The hangar and apron in the 3D preview now use X-Plane's own concrete and a pale sealed floor instead of drawn patterns, and the hangar shows its walls and roof from outside.**
- **Airliners now open seen from the apron in the 3D preview instead of through a wide lens inside the hangar.**
- **High detail in the 3D preview now shows liveries at 4096 pixels instead of 2048.** Sharper paint close up, for four times the graphics memory.
- **Ray-traced pictures now follow four times as many rays and take about two minutes instead of half a minute.** Saved pictures are named after the aircraft, livery and time.

### Fixed

- **SimBrief transition level no longer shown as FL07600.** SimBrief gives it in feet, so 7,600 ft now reads FL076 in the briefing.
- **Depth of field no longer shows doubled outlines in close-ups in the 3D preview.** The blurred parts keep smoothing for a few seconds after the camera stops.
- **The 3D preview no longer stutters in High detail while you turn the camera.**
- **Ray-traced pictures no longer come out grey and grainy with the hangar door shut, or dark and smeared with it open.**
- **Daylight no longer leaks into the hangar in the 3D preview.** Gaps under the walls and between the door leaves showed as white streaks.
- **The hangar floor no longer glares like a mirror towards the open door in the 3D preview.**
- **The A330 no longer looks flat and matte, or stands with its nose wheel off the floor, in the 3D preview.**

## [2.26.0] - 2026-12-16

### Added

- **The real sun in the 3D aircraft preview.** It stands where it will at your stand or runway at the hour you chose, shines in through the open hangar door and throws the aircraft's shadow across the floor.
- **An airfield outside the hangar door in the 3D preview.** Parked aircraft, ramp vehicles, hangars, a control tower and woods come from your own X-Plane, with birds by day, taxiway lights after dark, and the rain or snow of the weather you chose.
- **Ray-traced pictures of the 3D preview.** The camera button offers a second, slower picture in which light is followed as it bounces round the hangar, for true soft shadows and reflections; it takes about half a minute.

### Changed

- **The sky behind the hangar door now comes from a model of the atmosphere instead of a painted gradient.** Its colours at noon, dusk and night, the sun's disc, the hangar's shadow on the apron and the cloud cover of the chosen weather all follow from it.

## [2.25.0] - 2026-12-14

### Added

- **See an aircraft in 3D before you fly.** In the Launch dialog, switch the preview from Picture to 3D to turn the aircraft around in X-Plane's own hangar in the livery you picked, jump between views or walk round it on foot, switch on its own lights or switch the hangar's off, save the view as a 4K picture, and open the door onto the sky of your flight's hour and weather, with extras such as High detail and a floor reflection for a graphics card with room to spare; it returns to the picture when you start the flight, leaving the card to X-Plane.
- **Fuel planning for any aircraft you have flown.** X-Dispatch measures speeds, climb and descent rates and fuel flow on your flights and plans with them once climb, cruise and descent are covered; Settings → Flight planner lists each type and what it still needs.
- **Takeoff time in the flight planner.** Type it in UTC under the route: the landing time, the nav log's ETA at every fix, the winds aloft and the daylight follow it.
- **Step climbs in the flight planner.** Add a change of cruise level at any fix, or paste a route that files one (`SFD/N0450F360`); the profile, the nav log and the saved plan follow it.
- **Edit the route from the map.** Right-click a navaid, a fix or any spot to add it to the plan, a waypoint of the route to remove it, or an airport to make it the departure, destination or alternate.
- **Custom final in the flight planner.** Pick it in the approach list and set its length, the height above the airport and an offset; the profile, the nav log and the saved plan include the fix it starts at.
- **Airway network choice on the planner's Enroute heading.** Switch between by cruise level, high and low airways without opening Settings; an auto route is built again on the new network.
- **Edit a SimBrief route in X-Dispatch.** Edit in planner on the SimBrief card copies the plan into the planner to remove fixes or pick another SID or STAR; the plan on SimBrief stays as it was.
- **Companion app form checks the path as you type.** A path with no program behind it is flagged before saving, and a ? beside Arguments, Working directory and Delay says what each is for.
- **Landing report folds to a small pill instead of disappearing.** Click the pill to open the report again; it stays until closed or the next flight starts.
- **Landing report compares with your logbook.** It shows your best touchdown at that airport and the average of your last flights.
- **Fly again from the landing report.** Sets up final approach to the same runway and opens Launch.
- **Discord shows you are using X-Dispatch.** Route and aircraft type can be added, and all of it turned off, in Settings → Support.

### Changed

- **Copied landing image redrawn.** It now matches the app, with the date, the rating scale and where on the runway you touched down.
- **Starting after a scenery change now reads only the scenery packs instead of every airport.** Removing a pack still reads everything once.

### Fixed

- **Companion apps no longer reported as missing.** On Mac, an app picked from Applications would not open; X-Plane Map Enhancement added from the suggestion is now found where it is installed.
- **Add-on installs no longer fail on a file named CON on Windows.** Windows cannot create that file, so it is now skipped; the DWSim ATR failed every time.
- **No crash on connecting to X-Plane on older processors.** 2.24.0 closed as soon as X-Plane sent data on some older CPUs.
- **Airport no longer drawn from the old scenery after installing a pack.** After an install from the add-on manager or the Scenery Gateway the airport kept its previous layout until a restart, and that restart read every airport again.
- **Custom Scenery list no longer out of date.** A pack removed in Explorer or Finder stayed in the list, and deleting it failed.
- **FlyWithLua scripts packed in extra folders no longer refused.** The script and its files now go straight into Scripts.
- **Missing scenery libraries no longer overlooked in compressed tiles.** The check now reads compressed scenery too, which is most of it.

## [2.24.0] - 2026-12-08

### Added

- **Fuel planning for 16 airliners.** Pick the aircraft in the planner and the block fuel, time, climb and descent come from its own performance profile; click the fuel for trip, contingency, alternate, reserve and taxi.
- **Winds aloft.** Planned times and fuel fly the forecast upper winds along the route; turn it off in Settings → Flight planner.
- **Nav log.** Each leg with its ground speed, wind, time and the fuel left, ready to print.
- **Weights and fuel loading.** The fuel breakdown weighs the Flight setup payload against the aircraft's limits, and one click puts the block fuel in its tanks.
- **Your own aircraft performance.** Add or edit the figures for any type from the planner or Settings → Flight planner, and import or export `.lnmperf` files.
- **Navaid idents in Morse.** Each VOR, NDB and DME label on the map carries the ident's dots and dashes under the frequency, as a chart does; the navaid card and each ILS in the airport panel show it too, with a button that keys it on the station's tone, 1020 Hz for a VOR or ILS and 400 Hz for an NDB.

### Changed

- **The planner asks for the aircraft, not a class.** It follows the one loaded in X-Plane or chosen in Flight setup until you pick another; a type without a profile offers to add one instead of guessing the fuel. Turboprops are now told apart from pistons, and the fixed aircraft class setting is gone.
- **Flight planner settings regrouped.** Procedures, alternate and fuel each get their own block, and every aircraft profile is listed with its cruise speed and burn.
- **Procedure pickers in two steps.** The SID, STAR and approach lists name each procedure once; its transitions come in a second list under it, only when it has any. Hovering a picker shows the full name.

### Fixed

- **Approaches match the arrival runway.** The approach list offered every approach at the airport, so a plan could land on 27R with the ILS for 08L; plans saved that way get a fitting approach again.
- **Launch through Steam on Linux.** A Steam copy is started by Steam, so X-Plane no longer stops with the notice that it was started outside Steam's client runtime.

## [2.23.0] - 2026-12-05

### Added

- **The planner saves for add-on FMSs.** Next to Save to X-Plane, save the plan for the FlightFactor 757/767/777 and A320 Ultimate, Rotate MD-80/MD-11, JARDesign, IXEG 737 and the Reality XP Garmin GTN, in each one's own file and folder, and Save as… names the file yourself.
- **Flight planner settings.** A new Settings page picks whether a new plan is routed at once, high or low airways, direct legs and restricted areas for the auto route, the reserve and contingency in the fuel estimate, the default class, a cruise ceiling, ILS or RNAV first, the alternate range, the into-wind runway hint, and what the Save button writes.

## [2.22.0] - 2026-12-04

### Added

- **AI assistants can set up and start a flight.** Turn it on in Settings → AI assistants and Claude or another assistant on your computer can set up the flight, from SimBrief and the taxi route to the weather, launch it and read your logbook, while you watch.

### Changed

- **Settings pages tidied.** Every page follows one layout with one-line descriptions, and Tablet access is now translated.
- **Opening an airport settles in half the time.** One shorter flight that already leaves room for the airport panel, and the nav data around the airport is fetched once instead of twice.
- **Auto route is faster and no longer freezes the app.** Ocean crossings take about 40% less time to plan, with the same route as before.

### Fixed

- **A link opens the app window when it was closed.** On a Mac with the app still in the Dock, a route or airport link did nothing until you clicked the Dock icon.

## [2.21.0] - 2026-12-03

### Added

- **HD Mesh and other tile-only scenery zips install.** Each zip becomes its own pack in Custom Scenery.
- **VATSIM and IVAO in every Explore list.** Random, Weather and Routes get the network switch and show departures and arrivals at each airport.
- **RNAV waypoints have their own symbol on the route.** A four-pointed star; fixes that are also conventional intersections keep the triangle.
- **RADAR on an ILS or LOC with no initial approach fix.** The approach list shows it where the IAF would be named.
- **ALL TRAFFIC on a single ATIS.** An airport with no separate arrival and departure ATIS says so in the frequency list.
- **Custom scenery only in Explore → Weather.**
- **Arrows on a procedure show which way it is flown.** In the airport panel's procedure preview: along the route, the missed approach and round a hold.
- **Flight strip settings from the cockpit.** A button at each end of the flight strip window opens its settings under the strip, so you see it change as you set it.
- **Share a route as a link.** The link button at the top of the planner copies an x-dispatch.app address that opens the same route for anyone who clicks it, and the planner says so when their AIRAC cycle differs from yours.
- **Step climbs in the SimBrief page.** The navlog and the profile mark each fix where the cruise level changes and the new level, and the Performance tab lists them.

### Changed

- **Add-ons up to 100 GB install.** The limit was 20 GB.
- **The flight strip window drags from anywhere on it.** The pointer shows a hand, and its buttons drag it too when the press travels.
- **The flight strip window stays on screen.** It stops at the top and bottom edges.
- **Random's online filter works with IVAO.** "Online airports only" follows the network chosen at the top of the card.
- **SID, STAR and Approach tabs stay in view** while the procedure list scrolls.
- **ARR and DEP tags line up** in the runway list, arrival above departure.
- **Both sets of flight strip window buttons look the same.** The left set was dimmed.
- **No checkmark on the selected procedure.** The row is already highlighted, and the transition name no longer shifts.
- **Explore → Routes shows route names in full.**
- **Chart rows say what a click does.** The PDF icon reads "Open the PDF in your browser", and a shortened approach name shows in full when you hover it.
- **The Mac app is signed and notarized.** macOS opens it without the "Open Anyway" step or the Terminal command.

### Fixed

- **A turn published the long way round is drawn that way.** A missed approach or departure told to turn left or right past the opposite heading was drawn turning the short way (KCQX NDB-A).
- **Deleting an add-on retries when a file is briefly held.** A scanner or X-Plane holding one file left the folder half deleted.
- **Scenery libraries packed inside a wrapper folder install.** Airport Environment HD and similar were refused as "not a complete add-on".
- **7z add-ons install on exFAT drives on macOS.** The hidden `._` files macOS writes there stopped the install.
- **VATSIM sectors load when one approach sector in the source file is broken.** A single bad entry stopped all of them.
- **A full drive is reported before extracting.** Large 7z packs failed with "the archive couldn't be read" when the drive had no room.

## [2.20.0] - 2026-11-28

### Added

- **Copy coordinates for an INS.** The map's right-click menu shows and copies the point as `N45°59.9' E007°59.9'`, the format a CIVA INS takes.
- **Gate search shows on the map.** Gates matching the search become white discs and the others fade.
- **Livery thumbnail size.** A slider above the liveries makes their pictures larger or smaller.
- **Distance and course on every SID, STAR and approach leg.** Each drawn leg of a loaded plan carries its length and course, also the legs that have no fix of their own.
- **Direction arrows on leg labels.** The arrow points the way the leg is flown.
- **Online traffic colour.** Settings → Appearance draws VATSIM and IVAO pilots green, blue or each in its own colour.
- **Cockpit flight map.** Off by default: turn on Settings → Flight Strip → In-flight map and the strip's map follows your aircraft north-up after takeoff, then returns to taxi guidance on landing.
- **Approach chart shortcuts.** Open a matching FAA plate or overlay it directly from the approach list.

### Changed

- **Leg distance and course are written inside the route line.** No box around them, and a label shows only once its leg is long enough on screen to hold it.
- **Staffed centre sectors are tinted.** A VATSIM centre that is online is filled, not only outlined.
- **Panel opacity.** Hold Ctrl and scroll over the strip, its map, or a chart on the main map to adjust each independently.
- **Flight planner.** Undo a new plan until both endpoints are set. Compact and folded cards align with the clock, and Previous Plans drops the unused gate filter.
- **Airport card.** Switching airports opens Info. Arrival and departure ATIS broadcasts have explicit labels, runway chips stay on the right, and chart buttons keep their columns.
- **Procedure preview.** Fix, constraint and course labels use their route's colour.

### Fixed

- **Deleting or switching off a plugin X-Plane has loaded says to close X-Plane.** It used to name the plugin's folder as open in another program.
- **The vertical profile's hover card keeps its size near the right edge.** It no longer squeezes its values onto two lines.
- **An approach chart can be shown on the map again after removing it.** It used to say the chart could not be placed.
- **Right-clicking a fix gives its exact coordinates.** SID, STAR and approach fixes now snap too, the position no longer shifts with zoom, and minutes never read 60.

## [2.19.0] - 2026-11-25

### Added

- **FAA charts for US airports.** The airport card lists the airport diagram, departures, arrivals, approaches and minimums; a click opens the chart's PDF in your browser.
- **US approach charts on the map.** The layers button next to an approach in the airport card's Charts list lays the chart over the map where the FAA placed it, with a slider for how see-through it is.
- **A one-time notice that X-Dispatch is for flight simulation only.** It appears once at launch, before the usage-data question.
- **Helicopter procedures the FAA codes, at US heliports and airports.** West 30th Street's HUDSN ONE departure and COPTER RNAV (GPS) 210, and the COPTER approaches at LaGuardia, Southampton and Norfolk Chambers, show in the airport card and draw on the map; X-Plane has none of them, so the planner leaves them out.
- **The planner accepts US fixes X-Plane's data lacks.** A fix typed in the route that the simulator's database does not have is placed from the FAA's fix list and saved as coordinates, so the plan still loads.
- **An approach shows its navaids with the navaid layer off.** The VOR, NDB or DME the selected procedure is flown from is drawn with it.
- **A flight plan strip button in the map's left margin.** It sits above the vertical profile button while a plan is loaded.

### Changed

- **The FAA chart list comes only from the app's own download.** A `d-tpp_Metafile.xml` in Custom Data is no longer read, so an old copy cannot keep you on an expired cycle.
- **The planner leaves the map's left-margin buttons in reach.** It sits beside them, and the vertical profile and flight strip cannot be dragged over them.
- **A click brings the vertical profile or the flight strip above the planner and the airport card.** A click on a card puts it back on top.
- **The folded planner opens an airport and swaps the route.** Click either airport code, or the arrows between them.
- **Explore, Online: the VATSIM/IVAO switches sit above the wingspan filter.**
- **The strip's close button says "Clear flight plan from the map".**

### Fixed

- **A vertical profile or flight strip stuck under the toolbar comes back.** The 2.18 fix only ran while the profile was already on screen at startup.
- **A procedure turn no longer runs across the inbound course.** Its return leg stopped on the far side (Unalaska NDB-A).

## [2.18.0] - 2026-11-24

### Added

- **Zoom into the vertical profile.** The mouse wheel zooms, dragging moves along the route, and the bar under the chart jumps to any part of it; a double-click zooms back out.
- **US procedure labels without a manual download.** OBSTACLE, RNAV and ILS OR LOC come from the FAA's procedure index (names only, no charts), fetched once per cycle when you open a US airport; Settings, Navigation Data turns it off.
- **US RNAV SIDs and STARs are marked RNAV.**
- **Your last ten flight plans are kept.** The clock in the planner lists them, whole, and a click loads one back; it replaces the list of flown routes there.
- **VATSIM and IVAO traffic sits at its altitude when the map is tilted.** Aircraft on the ground stay on the ground.
- **Show or hide the flight plan strip.** A button next to Profile in the planner, and in the SimBrief panel; it also draws the plan again after it was cleared.

### Changed

- **Zoomed in, each airway leg shows its airway.** The label reads "Q167 20 nm 223°", and a direct leg shows distance and course only.
- **Clearing the flight plan from the strip can be undone.**
- **ILS OR LOC no longer needs IN_CIFP.txt.** The FAA's procedure index marks the approaches it missed and drops the few it named wrongly.
- **The vertical profile is smooth to hover and drag.** It no longer stutters on long routes.
- **Finding a route across an ocean is several times faster.** Doha to Miami on a North Atlantic track took 13 seconds; it takes 3.
- **The airport card keeps the VATSIM/IVAO switches above its tabs, and lists arrivals before departures.**

### Fixed

- **A departure that turns to intercept a radial is drawn the right way.** KDVT's DVT3 off runway 07R ran straight to the VOR instead of north along the radial first.
- **The flight strip shows 000 just before north.** It read 360 there while the compass read 000.
- **A delete or switch that fails on an open file names that file.** Close it and try again; a failed scenery delete no longer blames scenery_packs.ini.
- **Changing flight on a slow PC waits for X-Plane to finish loading.** It reported a lost connection after 45 seconds while X-Plane was still loading.
- **Dropping a start pin while the map loads no longer fails.** The pin appears once the map is ready.
- **The vertical profile and the flight strip can't be dragged under the toolbar.** One already stuck there comes back on the next start.
- **A missed approach that reverses course turns to the side the chart shows.** KMIA's LOC 8L ran back across the final approach instead of turning north first.
- **The airport card's active runways no longer blink out when a VATSIM ATIS drops for a moment.** Split arrival and departure runways also show in green.
- **Companion apps start the way Windows starts them.** An app that needs administrator rights gets the usual Windows prompt, batch files and shortcuts work, and X-Dispatch no longer needs to run as administrator.

## [2.17.0] - 2026-11-22

### Added

- **Click an airport code in the flight plan header to open it.** The map moves there and draws the airport.
- **US obstacle departures are marked OBSTACLE.** Place the FAA's `d-tpp_Metafile.xml` in X-Plane's Custom Data folder; without it nothing changes.

### Changed

- **The folded airport card is only as tall as its content.** It matches the folded flight plan.
- **The flight strip window has its buttons at both ends.** Close, lock and the taxi map stay in reach whichever side of the screen the strip is stowed on.
- **Swap departure and arrival from the compact flight plan card.**

### Fixed

- **The compact runway list hides every idle runway end.** It now also works when every runway is in use, as at LFPG in west flow.
- **Procedure fixes keep their procedure's colour.** The first fix of an approach flown direct no longer shows as an enroute fix.
- **Holds show on the flight plan map.** A hold in the missed approach is drawn with the missed approach.
- **A custom map URL with a tile placeholder in the host name is refused.** It was saved and then showed a blank map.
- **Some 7z add-ons no longer fail to install.** An archive whose listing held an empty row stopped the installer.
- **A procedure's transitions are no longer listed as if doubled.** A STAR or SID into several runways names the runway on each row, and the tabs count procedures.
- **Departures that start on a heading show in the procedure preview.** A SID with no fix before its first turn is drawn from its runway, as on the flight plan.
- **Settings scroll to the bottom at larger font sizes and zoom.**
- **Fix names stay visible in the procedure preview.** Course labels no longer hide them, and a hold's course sits on its inbound leg.

## [2.16.0] - 2026-11-17

### Added

- **ILS OR LOC approaches in the US.** With the FAA's IN_CIFP.txt in X-Plane's Custom Data folder, ILS approaches that also have LOC minima show as ILS OR LOC.
- **The airport card opens on what is in use.** Runways and frequencies list the active runways and staffed positions first; the chevrons by each heading show all.

### Changed

- **The network switches stay in view.** On the airport card and in Explore's Online tab they sit above the list instead of scrolling away.
- **The app log says why an error appeared.** Each error message is logged with what the app was doing and the cause, so a log sent on Discord shows it.
- **Launches and flight changes are logged with X-Plane's answer.** When X-Plane refuses a flight, the log keeps its reason and the scenery pack the airport came from.

### Fixed

- **The app no longer closes on its own after a long pause.** A freeze check added in 2.14 could shut the app down instead of recording the freeze.
- **The window opens right away, even with a large Custom Scenery folder.** The scenery check runs behind the loading screen instead of before the window appears.
- **ATIS letters on the airport card match the broadcasts.** Each ATIS shows its own letter, and on IVAO the controller that carries the ATIS shows it.
- **Dragging the flight plan strip no longer stops at its edge.** The drag lasts until the mouse button is released.

## [2.15.0] - 2026-11-16

### Added

- **Scenery packs that cover the same airport are flagged.** The Scenery tab names the pack X-Plane uses, and the airport card says which pack is in use.
- **Scenery groups and batch switches.** SimHeaven, ortho and airport families get one switch each; select rows to enable, disable or group them yourself.
- **Set a scenery pack's category by hand.** Right-click a pack to file it under the right tier; Auto-Sort follows your choice and never touches your order otherwise.
- **Pick a scenery variant at install.** Packs that ship option folders let you choose one before installing.
- **Install Gateway airports from the airport card.** When the Gateway has a newer version than your X-Plane ships, install, update or remove it in one click.
- **Last session summary in Settings → X-Plane logs.** How the last run ended, the build and GPU, and the known trouble lines.
- **Departures and arrivals in Explore → Online.** Each staffed airport shows how many flights are filed out of it and into it.
- **VATSIM and IVAO switches on the airport card.** Compare the two networks at an airport without opening Layers.
- **Departure and arrival runways on the airport card.** When the ATIS gives different runways for takeoff and landing, the card lists them apart and tags each runway DEP or ARR.

### Changed

- **Installs are checked file by file.** Every file is verified in place and re-extracted when missing, and the pack folder never appears half written.
- **Plugin and aircraft switches are all or nothing.** A rename that fails puts everything back.
- **The X-Plane log page shows errors only and folds repeats.** Identical lines collapse into one with a count.
- **Active runways lead the runway list.**
- **Staffed frequencies lead the frequency list.** Online positions come first, from ATIS to centre.

### Fixed

- **Large RAR archives no longer freeze the app.** RAR reading runs on its own thread.
- **RAR add-ons install again.** The first release candidate could not open any RAR archive.
- **Overwriting an add-on whose folder replaced a file works.** A CSL folder linked from another drive keeps receiving its files.
- **Localizer-only approaches show LOC, not ILS.** KSAN 27 and KSEE 27R have no glideslope.
- **The gate filter shows each code's real wingspan.** Code A and code B both read 20 m.

## [2.14.0] - 2026-11-11

### Added

- **Copy the route.** The flight planner and the SimBrief Route tab copy it the way SimBrief's Copy for Charts does, ready to paste into a chart app.
- **Click the airport's ICAO to recenter or switch.** Center the map on the airport again, or jump to your home airport or a favorite.
- **Lock the map flat.** Turn off Tilt the map in Settings → Graphics and an accidental right-drag can't tilt it.
- **XP12 or XP11 on every aircraft.** The aircraft list and Flight Setup show which X-Plane the aircraft was saved for.

### Changed

- **3D terrain steps aside while X-Plane is connected.** The sim keeps the video memory, and terrain comes back when you disconnect.
- **The SimBrief Route tab shows the whole route.** A long route wraps instead of being cut off.

### Fixed

- **Taxiway names stay readable over the green taxi route.**
- **Liveries show the picture for the selected model.** A livery shared by several models showed another model's picture.
- **Older scenery libraries no longer show as missing.** A library.txt saved on a classic Mac, like 000_Madagascar_Lib, is read in full.
- **The taxi route's "via" line follows your edits.** It appears as soon as you click or drag the route.

## [2.13.0] - 2026-11-09

### Added

- **Runway and gate length has its own unit.** Settings → Units; runway lengths, gate sizes and taxi distances follow it, altitude stays altitude.
- **Landing distance on displaced thresholds.** A runway end with a displaced threshold shows the distance left to land on.
- **VATSIM and IVAO switches inside Explore → Online.** Pick the network without leaving the list.

### Changed

- **One card per runway end on the airport card.** Each end carries its own ILS, landing distance and active colour.
- **ILS cones start at the threshold.** The beam and the course line no longer run along the runway from the far antenna.
- **VATSIM, Discord and Ko-fi show their own logos.**

### Fixed

- **ILS was missing on runways named with one digit.** KACK 6, KMIA 9 and KIAH 9 now show theirs.
- **Airspace fills no longer cover the selected airport and its ILS.**
- **ILS cones stayed hidden after zooming to a new airport.**

## [2.12.0] - 2026-11-07

### Added

- **Custom navaids and waypoints on the map.** `user_nav.dat` and `user_fix.dat` in Custom Data are read on top of the X-Plane data.
- **Area control in the airport frequency list.** The centre over the airport, and the approach facility when the airport has none of its own.
- **Largest gate on the Explore lists.** Each airport shows the wingspan its widest stand takes. Routes shows the tighter end.
- **Two more Explore lists.** Online shows airports with a controller on VATSIM or IVAO right now, nearest first. Logbook lists the city pairs you have flown, most flown first, one click to fly again.
- **Explore lists filter by gate size.** Pick a code letter, or the connected aircraft, and only airports that can park it are listed.

### Changed

- **The custom scenery switch says "Custom scenery only".** It is a filter.
- **Airspace boundaries drawn by class.** Classes D to G dashed, each class its own fill.
- **Navaid, ILS and airspace labels follow the basemap theme.**

### Fixed

- **Installing .7z and .rar add-ons works in the installed app again.** The bundled extractor was looked for inside the app package, where it can't run.
- **A damaged airport cache is rebuilt instead of failing every start.**
- **A plugin that can't be switched off while X-Plane runs says so.** The message used to blame folder permissions.
- **Disabling a scenery pack now holds.** The file X-Dispatch wrote lacked a header line X-Plane 12.4 requires, so X-Plane rebuilt it with every pack enabled.
- **ILS courses in the airport panel are right.** The magnetic course was taken for the variation, so 035°M came out as 345°M.
- **No more ILS from the airport next door in the runway list.**
- **The folded flight planner no longer covers the compass and track buttons.**
- **RNAV (RNP) approaches no longer listed as RNAV (GPS).**
- **One symbol per navaid station.** The DME half of a VOR or ILS was drawn as a second icon.
- **VOR compass roses point to magnetic north.**
- **The ILS centreline and glideslope wedge end together at 18 NM.**
- **The 50 NM area around an airport no longer cut short east to west at high latitudes.**

## [2.11.0] - 2026-11-01

### Added

- **Turn knobs from the Flight Strip.** Scroll over the autopilot speed, altitude, vertical speed or heading, the COM1 standby frequency or the altimeter setting to change it in X-Plane; click COM1 to swap standby and active. Works with the FlightFactor 777 and Zibo 737 MCPs. Off switch in Settings, Flight Strip.
- **Flight Setup has its own settings tab.** Close after launch and the launch arguments moved there from the X-Plane tab, next to a new setting for the port X-Plane's web server uses, and a list of environment variables set for X-Plane on every cold start, for the driver switches some Linux setups need. Change it when another program already has port 8086: X-Dispatch connects on the new port and starts X-Plane with it, so the two always agree.

### Changed

- **The X-Plane settings tab shows the X-Plane mark** instead of a generic aeroplane icon.
- **Accent colours now match X-Plane's own.** Buttons, links, the selected gate or runway, the measure line, the airport dot and the logo use X-Plane's brand blue, and the VFR, MVFR and LIFR colours are a touch brighter.

### Fixed

- **A clear message when X-Plane is running but X-Dispatch cannot reach it.** When X-Plane starts while another program holds its web server port, it runs without the connection X-Dispatch needs, so there is no Change Flight button, no Flight Strip and no aircraft on the map. Pressing Launch used to answer "use the Change Flight button". It now names the program holding the port when one still does, or explains that the port was taken when X-Plane started, and says to restart X-Plane. If X-Plane only finished starting a moment ago, the flight goes through as a Change Flight instead.

## [2.10.0] - 2026-10-31

### Added

- **The add-on installer opens every kind of download.** Drop a .zip, .7z or .rar, a split download (`.7z.001`, `.part1.rar`), an archive with another archive inside, a password-protected archive (the app asks for the password), or a plain folder. An archive whose name lies about its format still opens. Several files dropped or picked together are read as one drop.
- **Everything in a download is installed at once.** A package holding an aircraft, its plugins and a scenery, or a livery pack with several paints, is listed as separate add-ons with a tick box each, and one button installs the ones you keep. Archives laid out like the X-Plane folder (`Aircraft/…`, `Resources/plugins/…`) are understood too.
- **See what an install replaces before it happens.** An add-on that is already installed shows the installed version next to the new one (or the navdata cycle), and you choose Overwrite, which keeps files the new version doesn't replace, or Clean install, which removes the old folder first, backs up your liveries and settings and puts them back. The result tells you where the backup went.
- **Liveries are recognised and go to the right aircraft.** A livery for the Zibo 737, ToLiss, FlightFactor 777, LevelUp, X-Crafts, Felis or Rotate aircraft, or for any aircraft whose livery ships its icon, is installed into that aircraft's liveries folder. The installer says which aircraft it is for and warns when that aircraft isn't installed.
- **Navdata is read before it is installed.** The provider and cycle are shown, and GNS430, UFMC and FlightFactor 777 data go to their own folders under Custom Data.
- **Scenery that needs a library you don't have says so.** The Scenery tab marks each pack whose tiles use objects from a library that isn't installed, and names the library with a link to its download page, or to an X-Plane.org search for it. The installer shows the same warning before you install a scenery.

### Changed

- **The installer's progress bar runs from start to finish.** It used to jump back with every file.
- **Installer messages are in your language and say what to do.** A missing part of a split download names the missing file; a damaged archive says to download it again; a folder X-Dispatch can't write to points at the folder's permissions.

### Fixed

- **Startup no longer hangs on "Checking for changes".** Since 2.9.0 the app read through every procedure file in your nav data before showing the map, which took a minute or more on Windows and left the window "Not Responding". That work now runs in the background: the map comes up right away, and the procedures-only airport filter fills in a moment later on the first launch after a nav data update. Later launches reuse the answer. The loading screen also says when it is fetching the airport list and how long it has been waiting, instead of a label that no longer applied.
- **Dropping a .rar or .7z add-on always failed with "EXTRACTION_FAILED".** Every release since 2.4 shipped without the pieces needed to open them. Both work now, including RAR5 and multi-volume RAR.
- **A scenery with both library.txt and Earth nav data at its top level was installed as a library.** It is a scenery.
- **A stray blue marker followed the Add-on Manager's tabs along the dialog's right edge.**
- **Opening Settings or another window with the flight planner docked no longer stutters.** The planner, its procedure pickers and the map were redrawn every time a window opened or closed, which showed as a short freeze at large airports. They now stay put.

## [2.9.0] - 2026-10-26

### Added

- **See what time it is at the airport.** The airport panel shows the local time at the selected airport with its offset from UTC, so when you browse for a place to fly you know whether it is morning or night there. The flight planner shows it under the departure and the arrival too. With the toolbar clock following X-Plane time, the readout follows the simulator's clock and says so.
- **Show only airports with instrument procedures.** A new switch under Layers, Airports, hides every airport that has no SID, STAR or approach in your nav data, so an IFR flight can be planned from the map without opening each airport to find out. Reset Filters turns it off again.
- **A reference ID for problem reports.** Settings, Support, shows a short ID next to the crash reports switch. Paste it with your message on Discord and your report can be matched to what the app saw, so it gets looked at faster. The ID is random, holds no personal details, and goes away when you turn crash reports off.
- **The flight planner has a compact view and folds away, and the airport panel closes.** Two buttons in the planner's header: one switches to a compact read-out of the plan, the airports, times, figures and route with nothing to edit, small enough to leave the map's zoom and compass controls clear while you fly; the other folds it to a slim rail showing the route's ends, as the airport panel already does. The airport panel gains a close button next to its chevron, and its header no longer wraps.

### Changed

- **Start at departure keeps the planner open.** It switches to the compact view beside the airport instead of closing, so the plan stays in sight while you pick a stand.
- **A loaded flight plan is framed in the part of the map you can see.** The planner, the airport panel, the top bar and the profile strip no longer cover the ends of the route. Open or close a panel and the plan reframes itself, unless you have dragged or zoomed the map since, in which case your view stays put. Flying to an airport centres it in the visible area too.
- **Your aircraft is drawn as its real silhouette again.** The map shows the outline of the type you are flying, the same shapes the traffic layers use, in your chosen colour with a black edge, at the fixed on-screen size from 2.8. A type without a shape gets the generic airplane, and a helicopter without one gets a drawn helicopter with its rotor.
- **Approaches are listed by their chart names.** The airport panel and the planner's approach picker now read "ILS Z RWY 04L" or "RNAV (GPS) T RWY 29" instead of the nav data codes like I04LZ and R29-T. The code is still shown in small print beside the name. This comes from the nav data itself, so it works at every airport in the world, not only in the US.
- **The flight plan strip is easier to move around.** Buttons at each end jump straight to the departure or the arrival, the arrows next to them move a screenful at a time, and the mouse wheel scrolls the strip. The edge fades out where more waypoints are hidden, and the strip scrolls to a waypoint you pick on the map.
- **An X-Plane .fms file now opens in the flight planner.** The SID, STAR and approach the file names are loaded from your nav data and drawn in their own colours, the same as a plan built in X-Dispatch or imported from SimBrief. Files from SimBrief, Little Navmap and FlyCharts all work. A procedure your nav data does not have is pointed out under "Adjusted" so you can pick another.

### Fixed

- **Add-on Manager tells you when a delete, toggle or scenery change fails.** Deleting an aircraft, plugin, livery or script, or saving, sorting and restoring the scenery order, failed silently when X-Plane's folder refused it. A message now says what happened, and the usual cause, an X-Plane folder under Program Files that needs administrator rights, is named.
- **The airport panel shows elevation in your chosen unit.** It was always feet with an apostrophe, whatever the Units setting said.
- **Airport names show in the flight planner header for imported plans.** A plan opened from an .fms file or a shared link had the words "Departure" and "Arrival" under the ICAO codes where the airport names belong.
- **Changing the flight no longer reports "fetch failed" while X-Plane loads it.** X-Plane stops answering while it loads a new aircraft, so the request went through but the reply never came and the launcher showed an error. It now waits for X-Plane to come back and closes as normal. If X-Plane really does not come back, the message says the connection was lost and that the flight may have loaded anyway.
- **SimBrief exports can be typed on any FMC.** Exported plans were named with an underscore, like LOWS_LOWW.fms, which an FMC keyboard such as the A330's cannot enter. They are now named LOWSLOWW.fms, the same as the planner's Save to X-Plane.
- **Plans saved to X-Plane carry the real airport elevations.** The departure and arrival lines of the .fms file said 0 ft. They now give each airport's field elevation, as other planners do.
- **Flight plans saved by an aircraft's own FMC open in the planner.** The Zibo 737's MCDU, among others, writes .fms files in the older X-Plane 10 layout, which the import refused with "Couldn't read this flight plan". They now open like any other, with the runway the FMC wrote as a fix taken as the landing runway.
- **Holding patterns are drawn as proper racetracks.** The two turns of a hold on an approach or missed approach started a quarter turn out of place, which drew a hook at the holding fix and left the oval open. The turns now join the legs cleanly in both directions.
- **The STAR no longer starts one leg early in a planned route.** The leg into the fix where the airway hands over to the STAR is drawn and labelled as the airway, as SimBrief plans already were.
- **The approach picker no longer guesses a transition.** Where every version of an approach has a transition, the planner used to take the first one before it knew your STAR, and kept it. It now waits and fills in the transition that starts where your STAR ends.

## [2.8.2] - 2026-10-17

### Changed

- **The Flight Strip reads like a cockpit display.** Live values are white, the selected autopilot values sit in magenta right above the digits they belong to, Mach reads as M .78, and the track over the ground replaces the NAV1 frequency under the heading.
- **Put the Flight Strip's readouts in your own order.** In Settings, Flight Strip, drag a readout to move it along the strip.
- **COM1 and QNH can join the Flight Strip.** Switch them on in Settings, Flight Strip: the active frequency with the standby under it, and the altimeter setting in hPa with inches of mercury under it. Both are off until you want them.

### Fixed

- **The Flight Strip no longer changes size as the numbers change.** Every value keeps room for its widest reading, so a vertical speed swinging from 0 to -1,200 or a wind picking up leaves the strip, and the popped-out window, exactly where they were.
- **The Flight Strip's taxi map follows the route you are on.** With a departure and an arrival both planned it showed only the departure, so a route planned after landing never appeared, and a route you cleared stayed drawn.
- **Taxi instructions stay readable on a narrow Flight Strip.** With only a readout or two shown, the next instruction wraps onto a second line instead of being cut off.
- **The Flight Strip's heading is magnetic**, like the heading bug above it and the track under it. It showed true heading, so where variation is large the value and the bug disagreed even with the aircraft on the selected heading.

## [2.8.1] - 2026-10-17

### Changed

- **Your aircraft symbol has a size and colour of your choosing.** In Settings, Appearance, pick small, medium or large, and white, magenta or orange. It keeps the same size at every zoom level instead of growing as you zoom in.
- **In flight, your aircraft casts a shadow on the ground** that drifts further from the symbol as you climb, and the label shows an arrow while you climb or descend. The shadow can be switched off in the same place.
- **The line ahead of your aircraft showing where you will be in a minute is gone.** The symbol and its shadow carry the picture on their own.

### Fixed

- **A taxi route can no longer be sent out and back along the same taxiway.** Dragging a point to where the route would have to taxi there and back shows it in red and leaves the route as it was, and clicking a point behind the route shortens the route to that point.
- **The ends of a taxi route are easier to move.** The dots at your stand now drag the route's start or end, and the route keeps meeting your stand while that end stays on the stand's taxiway. Grabbing near an end no longer adds a point instead, and stepping an end back along the route no longer jumps to a taxiway beside it.
- **A SimBrief route no longer skips the last fix of the SID.** The line used to cut from the fix before it straight to the first airway fix; it now flies through the SID's exit fix, as the navlog does.

## [2.8.0] - 2026-10-16

### Added

- **Edit, add and total up your logbook.** Change a flight's airports, aircraft, times and landings, add a flight by hand, and see totals at the top: flights, block and air time, distance, landings, average and best touchdown.
- **Export and import the logbook as CSV.** Export every flight to a spreadsheet, and import one back; flights already in the logbook are skipped.
- **Remove a point from your taxi route** by double-clicking it, and undo any change to the route one step at a time.

### Changed

- **Reshaping a taxi route is easier to follow.** While you drag the route, the point slides along the taxiway under your cursor and shows its name, the new route is drawn in place of the old one, and it turns red where there is no way through; letting go there keeps the route you had. Points you add stay on the route instead of being dropped when it passes them twice.
- **Taxi routes keep to taxiways wide enough for your stand's size.** A narrower taxiway is used only when there is no other way.
- **The Flight Strip's taxi map no longer pops open when you land.** It closes at takeoff and opens again only when you press the map button.
- **X-Dispatch uses less CPU while it sits behind X-Plane.** The main map stops following your aircraft while the window is hidden and catches up as soon as you bring it back.
- **X-Dispatch uses about 500 MB less memory and starts faster.** The navigation and airport data now stays on disk instead of being loaded into memory at launch.

### Fixed

- **Taxi routes to the runway stop at the holding point.** A departure route now ends where you hold short, at the entry nearest the runway end, instead of running onto the runway or back down it. Routes no longer double back on themselves or take an exit the wrong way, and they cross runways only when there is no way around. An arrival route starts at the exit you can make after your rollout, not at the far end of the runway. Fields without a parallel taxiway still get a route that backtracks the runway.
- **Taxi routes start and end right at your stand.** The route used to begin at the next junction along the taxiway, sometimes a few hundred metres away.
- **The taxi route distance is right again.** A route that crossed or used a runway showed a much longer distance than you would taxi.
- **A locked Flight Strip can be unlocked again on Windows.** With display scaling above 100%, the lock button sat where clicks no longer reached it, so the strip stayed locked.
- **The satellite basemap no longer starts with terrain shading on it.** With shading switched on for another basemap, the imagery came up darkened by hillshade and contour lines until the switch was toggled.

## [2.7.0] - 2026-10-16

### Added

- **A taxi map in the Flight Strip.** Press the map button and a heading-up view of the airport opens under the strip, with your taxi route, taxiway and runway labels and your aircraft on it. It follows you as you taxi, and tells you when no route is planned yet. Without X-Plane it previews the route from its start. It works in the popped-out strip too.
- **Load a VATSIM or IVAO pilot's flight plan.** Open a pilot's card and press the plan button to hand their filed route to the planner. Speed and level notes are dropped, a filed SID or STAR goes into the procedure picker, and one line tells you what was changed.
- **The Flight Strip hides while X-Plane is away** and comes back when it reconnects, without taking focus. A strip you opened yourself before X-Plane was running stays up.

### Changed

- **A new symbol for your aircraft on the map.** One clear airplane, or helicopter, in the app's colours. It stays the same size whether you look at the whole globe or the terminal area, grows a little on the taxi map, and a line from the nose shows where you will be in one minute at your current speed. The blurry silhouette, the glow, the shadow and the blinking lights are gone.
- **Online ATC shows on the airport itself.** A staffed airport gets a ring on its dot and a letter for each position next to its name. Hover for the summary, click for every position with its frequency and ATIS.
- **VATSIM and IVAO share the same pilot and ATC cards.** The separate IVAO popup, trails and badges are gone.
- **The Flight Strip window buttons sit inside the strip,** always visible and sized with it.

### Fixed

- **Starting on a runway with a one-digit name, such as 8L, works again.** X-Plane only accepts two-digit names, so the launcher now sends 08L. About 3,600 runway ends were affected.
- **The taxi planner follows an imported flight plan's runways.** It used to look at the plan only when you picked a gate. A route you drew yourself is never replaced.
- **The SimBrief Performance tab no longer crashes** on plans without runway analysis; it says the takeoff and landing report is not available.
- **A locked Flight Strip takes the first click** on its buttons on Windows.
- **The Windows installer has its icon back.**

## [2.6.0] - 2026-10-14

### Added

- **Taxi guidance in the Flight Strip.** On the ground, the strip shows your next turn and how far away it is, the taxiway you're on, runway crossings and where to hold short, with an arrow pointing the way. The taxi planner suggests a route to your SimBrief runway, and the map draws it up to the hold line and trims it as you taxi. It works in the popped-out Flight Strip too.
- **Beta updates.** When a beta is available, switch on Beta updates in Settings > About to get each beta as it comes out. When the full release catches up, you move to it automatically and the switch turns off. Switch it off at any time to go back to the latest full release.

### Changed

- **X-Dispatch now updates itself on Windows, macOS and Linux.** Updates download in the background and install when you restart or quit, and after this one they only download what changed, so they are much smaller. On Windows this update moves you over on its own. On macOS and Linux, download this version once from the website; from then on it updates itself. On macOS you still confirm Open Anyway the first time you open it.
- **A tidier About page.** Update status, the update button and the beta switch sit together under Updates.
- **Aircraft with the same name are easy to tell apart.** The list shows what differs between them, such as their folder or file name, the flight setup shows the aircraft's file, and search finds aircraft by their path.

### Fixed

- **Clicks on the map keep working after switching X-Plane installation.** Gates, runways, the right-click menu, pins and the measure tool stopped responding until X-Dispatch was restarted.
- **Double-clicking the Flight Strip padlock no longer locks it again,** and unlocking no longer puts the close button under your cursor.

## [2.5.0] - 2026-10-12

### Added

- **Lock the Flight Strip window so clicks pass through to X-Plane.** Use the padlock in the strip's corner, Settings, View > Lock Flight Strip, or Ctrl+Shift+K (Cmd+Shift+K on macOS). Click the padlock again to unlock it. On Linux the padlock stays hidden while locked, so unlock from the menu or the shortcut.
- **A Flight Strip tab in Settings.** Lock the window, keep it on top, open it automatically when X-Plane connects, and choose its size, opacity and which readouts it shows.

### Changed

- **One Flight Strip at a time.** Popping the strip out hides it on the map, and closing the window brings it back.
- **The Flight Strip window keeps the strip's shape** when you resize it, and can no longer be maximized.
- **Flight Strip size and opacity moved** from Appearance to the new Flight Strip tab.
- **Clearer VATSIM pilot and ATC cards.** Click a pilot to see where they are flying, their altitude, speed and full route, in your units and language. Click an airport's ATC badges to see every position with its frequency and ATIS. Both stay up to date while open.

### Fixed

- **Launching at a gate whose name has extra spaces no longer stops at X-Plane's main menu.** Gate names are now sent exactly as the scenery writes them.
- **Tablets show the same flight plan as the desktop.** Each device used to keep its own copy, so a tablet opened the plan it last had. Edits on any device now reach all of them, and the latest edit wins.
- **The update notice's Download and Later buttons work while a dialog is open.**
- **X-Dispatch starts again after quitting with the Flight Strip window open.** Closing X-Dispatch now closes the strip window too.
- **VATSIM controller sectors no longer go missing.** The sector overlay could stay empty or out of date.
- **Every staffed ATC position at an airport shows on the map.** Delivery, Ground, Tower and Approach badges were stacked on top of each other, so only one was visible.

## [2.4.3] - 2026-10-11

### Fixed

- **Gates and runway ends could not be clicked on the first launch after installing.** The map waited for a ready signal that never came when a basemap tile failed to download, so clicking a start position did nothing until a relaunch. The map engine is updated to 6.14, which carries the fix.
- **A refused Change Flight no longer looks like a success.** When X-Plane rejects the flight it is sent while running, the launch dialog now stays open and shows X-Plane's own reason, such as an unknown ramp or a missing aircraft file, instead of closing as if the flight had started.
- **Startup no longer fails when Windows is still holding the old database.** After an update that changes the database layout, a virus scanner or the previous instance could keep the old file open for a moment, and X-Dispatch quit with a "Failed to initialize the database" error. It now starts with a fresh database and overwrites the old file once it is released.
- **A tablet that opened X-Dispatch before an update no longer gets stuck on "could not load".** The page reloads itself once when a part of the app fails to download, which is what happens when the desktop was updated while the tablet still had the old page.
- **A clear message when the map has no graphics acceleration.** Instead of a technical WebGL error, the map panel now says what usually causes it, a Remote Desktop session, hardware acceleration turned off, or a graphics driver that failed to start, and what to try.

### Changed

- **Smoother map tiles.** Tiles fade in instead of popping, parsed tiles are kept for more zoom levels so panning back or zooming out and in no longer reloads them, and zooming in shows coarser tiles while the sharper ones arrive.
- **Sharper map on large high-DPI windows.** The map canvas is no longer capped at 4096 pixels per side, which silently reduced the resolution on 4K and scaled displays.

### Removed

- **The on-disk map tile cache.** Tiles now use the system HTTP cache, which follows each provider's own caching rules. The old `tile-cache` folder in the app data directory is no longer used and can be deleted to free up to 500 MB.

## [2.4.2] - 2026-10-11

### Added

- **Readable labels over imagery.** On satellite and other image basemaps, place names are white with a dark halo, countries and states in bold, water in light blue. A new Map labels block under Graphics, shown for image basemaps only, lets you hide label categories and set their brightness and size, applied live.

### Fixed

- **Upper airways and holds were missing.** Airway segments published up to FL660 and holds with no ceiling were dropped when the database was built, so typed routes on European upper airways such as `PINAR N870 PONEN T600 CASPE` failed with "airway does not connect the points". The airways database rebuilds on first start.
- **A start that goes wrong is no longer a black window.** If X-Dispatch cannot load, or an error takes the whole window down, you now see what happened with Reload and Open log file buttons and the log path. A window that stops responding asks whether to reload it, keep waiting or quit. On a tablet, a browser that cannot reach the computer shows the app with a reconnecting notice after a few seconds instead of a blank page.

## [2.4.1] - 2026-10-10

### Added

- **Last published track set.** Outside track hours the planner keeps the last North Atlantic set on offer, marked "Last published", so you can still plan a crossing in the morning before the day's eastbound set is out. Hover the label to see when the next set is usually published. The set is remembered between launches.

### Changed

- **Explore lives in the planner.** The Explore pane on the map is gone. Open the planner and use the Random, Routes and Weather buttons in its header: a route fills both airports, a random or weather pick becomes the arrival. The toolbar Explore button opens the planner on Routes. The Featured airports and VATSIM events tabs are removed; the VATSIM map layer stays.
- **Swap** starts the return leg over: a new route, cruise level, alternate and procedures, routed in one go. Before, it reversed the old route and kept the old level, so one-way airways ran the wrong way and the alternate belonged to the other airport.
- **Cruise level picked for you** now lands on a level the tracks offer and inside what your route allows, odd or even for your direction. Picking a track moves the cruise onto that track's levels. Changing the level on a plan Auto route built routes it again for the new level.
- **Clearer level warnings.** The banner names the airway behind a limit, for example "L10 stops at FL250". When two airways never share a level it says so and points you to Remove instead of an Adjust button that cannot help. Shorter, plainer wording throughout the planner.
- Auto route is the blue button, so the main action stands out.

### Fixed

- Auto route could mix a low airway into a high-level plan, leaving no level that fit the whole route and an Adjust button that flipped between "above the ceiling" and "below the floor". The router now only uses airways published at your cruise level.
- Flights across the Pacific: fixes beyond the dateline were reported as not in the database, the route drew a giant loop around the globe, Show on map framed the wrong side of the world, and the North Atlantic tracks panel appeared.
- Polar routes such as London to Tokyo or New York to Hong Kong found no route.
- Routes over France at high levels found no route, since France has removed most of its upper airways. Auto route now flies direct between en-route fixes there, as the real airspace works.
- Atlantic crossings could find no route at all while both track sets were published.

## [2.4.0] - 2026-10-10

### Added

- **North Atlantic tracks** in the flight planner. Pick a track from today's message, see its levels, fixes and remarks, and let Auto route fly it from entry to exit. The planner warns when your cruise level is not available on the track. A new map layer draws the day's tracks, and clicking one routes through it.
- **Airway checks** in the planner. If you type an airway the wrong way, or at a level it is not published for, the planner tells you under the route and shows the levels it allows. When your cruise altitude does not fit the route, or is odd where it should be even for your direction, an **Adjust** button fixes it in one click.
- **Random destination.** Choose a departure, how long you want to fly, and your aircraft class, and get five random destinations. Filter by domestic or international, custom scenery only, destination weather, or VATSIM ATC online. Find it under Explore > Routes > Random, or from the dice button in the planner.
- **Better runways on the map.** Displaced thresholds, overruns and blast pads are drawn, with the markings and lights in the right place. Water runways appear as lanes and can be used as start positions, so seaplane bases work from the Start tab and the map.
- **New Layers panel.** The long Layers list is now a compact panel that fits on a 1080p screen: airport types and surfaces as chips, nav layers as switches, overlays as tiles, and range rings with an hour picker. It stays open while you change things.
- **Open from links and files.** Links such as `xdispatch://airport/EHAM` can open an airport, a route, a SimBrief plan, the launcher or settings, even when the app is closed. `.fms` files open from Finder and Explorer with Open With. Recent airports show in the Dock menu on macOS and the taskbar jump list on Windows.
- **Application menu** on every platform with working shortcuts, including Settings, Check for Updates and Help links. Windows and Linux get a menu button in the title bar. Press Cmd+/ or Ctrl+/ to see all shortcuts. Cmd+W closes a dialog before the window, and Ctrl+W no longer quits the app.
- **Desktop window settings** under Appearance: keep X-Dispatch running when you close the window on macOS, bounce the Dock or flash the taskbar when X-Plane connects or an update is ready, and show recent airports in the Dock or jump list.
- **SimBrief username.** Enter your SimBrief username instead of hunting for the numeric Pilot ID. Both work, in Settings and in `xdispatch://simbrief` links.
- **Send to FMS** from the briefing footer. Each export target you set up is one menu entry, with "Send all" when you have several. With none set up, the menu takes you to Settings.
- The SimBrief briefing says when the plan was generated and which AIRAC cycle it uses, next to Refresh.
- A banner under the title bar tells you when you are offline.
- Planner: **Undo** after New plan or Clear, and skipped route items say why.
- Launcher: choose live weather, a preset or your own; the Real button shows a summary of today's METAR. Weight & Fuel is one card with your takeoff weight, the maximum and the margin. The launch summary sits right above the Launch button.

### Changed

- **SimBrief briefing, rebuilt.** One screen, same height whichever tab you pick: the route and the Import button at the top, then four tabs: Route, Fuel & weights, Performance, Weather & NOTAMs. Hover the vertical profile and the navlog scrolls to that fix. The navlog shows real ETAs, not elapsed time. Fuel and weights follow your unit settings, whatever units your SimBrief account uses.
- **SimBrief routes on the map** draw like planned routes: the SID, STAR, airways and oceanic tracks in their own colours, with the route starting and ending at the airports.
- The flight card on the map is a summary: route, alternate, time, cruise level, block fuel and takeoff weight, with one button to the full briefing. Collapsed, it still shows the flight number, the route and the cruise level.
- SimBrief errors tell you what to do: unknown user, no plan on file, no connection. With no SimBrief account set up, the briefing has a button straight to the SimBrief settings.
- Large airports such as Paris, Frankfurt and Atlanta load several times faster, with no visible change. The Surface detail setting is gone, since there is nothing left to choose.
- Auto route is faster, picks airways for your cruise level from the start, and the plan no longer flickers while it redraws. Before, a jet route built before the cruise altitude was set could end up on low airways capped at FL195.
- The planner shows departure and arrival in their own blocks, with a swap button between them and the aircraft class next to the figures it affects.
- The airport filter now hides every filtered airport, and favourites no longer draw twice. You cannot switch off the last airport type or runway surface.
- The country filter lists each country once. The scenery files spell the United States eight different ways.
- Taxi distance, thermals, approach and boat distances, launch history and the air-start altitude follow your unit settings. Wind stays in knots.
- Long names and translated labels no longer overflow, and every button shows a focus ring when you tab to it.
- Zoom keys change the interface size and show the percentage.
- macOS: the title bar dims when the window is inactive, follows your double-click preference, and adapts to full screen.
- The add-on installer explains why a drop cannot be installed: a folder (zip it first), a file that is not .zip, .7z or .rar, an archive with no add-on inside, or several files dropped at once.
- About credits Gilles for testing and community.

### Fixed

- Opening some SimBrief plans crashed the briefing, for example a short flight with no route legs. SimBrief plans are now read in the format SimBrief recommends, which also makes the download much smaller.
- The AIRAC cycle in the SimBrief briefing was always blank.
- The SimBrief vertical profile started at top of climb instead of the departure airport, and did not land at the arrival.
- The SimBrief navlog showed every Mach as M0.00.
- SimBrief weather showed cloud ceilings as BKN8000 instead of BKN080.
- The flight card's "Open full OFP" button opened a broken link.
- One-way airways and the split between low and high airways were read wrong from the navigation data. This affected Auto route and the airway layers on the map. The navigation data is read again once on the first launch after updating, so the first start takes a little longer.
- Clicking a VOR or NDB always shows its type, name and frequency, including waypoints of a loaded plan. NDB frequencies in built plans were shown divided by 100. Localizers can be clicked to see their runway and course.
- The launcher weight panel and the loading error screen no longer show raw translation keys.
- If a METAR refresh fails, the last report stays instead of disappearing.
- Settings can no longer lose your X-Plane installations when the folder is missing or a file is unreadable. Switching installs clears the previous install's X-Plane version.
- Quitting is faster: the navigation data is only saved when something changed.
- If the app window crashes, it reloads itself. A second crash within a minute asks whether to reload or quit.
- The landing notification shows the touchdown rate in your chosen vertical speed unit.
- The title bar keeps its size and stays clear of the window controls at any interface zoom.
- Terrain shading stays off on satellite and other image basemaps, where it only darkened the picture.

## [2.3.1] - 2026-10-04

### Added

- The flight strip window has an opacity setting under Appearance, so you can see the simulator through it.

### Changed

- The Dark and Light map themes now come from OpenFreeMap. CARTO started requiring an API key, so this keeps them free and watermark-free. If you used either theme, you are moved over automatically.
- The flight strip window has no title bar. Drag the strip to move it, drag the edges to resize it, and the strip scales to fit. Hover it to show a close button.
- The pop-out button on the flight strip also closes the strip window, and shows a close icon while it is open.

### Fixed

- The flight strip window stays above X-Plane in fullscreen, and no longer disappears when you minimize X-Dispatch.
- Sea borders along coastlines are no longer drawn on the Dark and Light maps.
- Aircraft in the launch list no longer overlap with the large font size.

## [2.3.0] - 2026-10-04

### Added

- **Tablet access**: open X-Dispatch in the browser of a tablet or another computer on your network. Turn it on under Settings > Tablet access and scan the QR code. The desktop app keeps talking to X-Plane, and the map runs smoothly on the tablet. You can see connected devices, disconnect them, reset the pairing and change the port. Actions that need the desktop, such as file dialogs and add-on installs, are shown disabled on the tablet.
- **Vertical profile**: a strip under the map shows your planned climb, cruise and descent, top of climb and descent, procedure altitude restrictions, the terrain under the route and the safe altitude for each leg and the whole route. Hover it to see where that point is on the map. Climb and descent follow whether you fly a jet or a prop. Open it from the planner, the flight plan bar or the map button. SimBrief plans use the same chart.
- **Right-click menu** on the map: start your flight there, copy the coordinates in your chosen format, read the terrain elevation or centre the map.
- **Measure tool**: right-click > Measure from here to measure distance and course across as many points as you like. Points can be dragged or removed. Start on a VOR or NDB to read the radial.
- **Units** settings: choose units for distance, altitude, speed, vertical speed, weight and coordinates, each with a live example. They apply across the planner, SimBrief, airport info, logbook, launch screen and map.
- Courses can be shown magnetic, true or both, using the current world magnetic model. This covers ILS headings, gate headings and bearings on the map.
- The planner picks a SID, STAR and approach for you from the runways and the route, including the approach transition the STAR leads to. Your own choice is always kept.
- **New plan** button in the planner, and a clear button on each airport field. SimBrief and file plans are left alone.
- Clicking a route waypoint or navaid shows its planned altitude.
- Satellite and other image basemaps now show borders, place names, road names and points of interest, in the app language.
- Country, region and large water names on the map now follow the app language instead of staying in English. Town names keep their local spelling as before.
- The flight strip has its own size setting under Appearance, and a button that opens it in a small always-on-top window you can keep over the simulator.
- The About page shows what the updater is doing (checking, downloading, ready, failed) and has a **Check for updates** button. On Windows, a downloaded update now offers **Restart now** inside the app instead of a system dialog.
- About lists the third-party software X-Dispatch uses, with their licenses, in a searchable list.

### Changed

- SIDs, STARs and approaches are drawn much closer to the charts: DME arcs, course and radial intercepts, holds and procedure turns, and the missed approach dashed. Loops and odd detours at some airports are gone.
- The flight plan line is clearer: one colour per SID, STAR and approach, leg distance and course written on the line, procedure names on their legs, and waypoint labels that thin out as you zoom out.
- Map tiles stay sharp on displays with scaling such as 125% or 150%.
- The interface font ships with the app, so X-Dispatch no longer contacts Google Fonts at startup.
- Only the Interface Zoom setting changes the interface size now. Ctrl + and Ctrl - no longer change it.

### Fixed

- US airports such as KJFK, KORD and KSFO no longer lose runways in the flight plan builder.
- Procedures that start or end at a runway now draw from the runway itself, including the missed approach climb-out.
- Procedure speed limits and second altitude restrictions are read correctly.
- Zooming in with the mouse wheel no longer jumps the map back to an earlier view.
- Airport search results no longer open behind the planner.
- Daylight on satellite and light basemaps no longer washes the map out.
- Your aircraft, flight trail, VATSIM and IVAO pilots and X-Plane traffic stay above airport layouts such as gates and taxiways.
- Windows: a failed update check at startup is retried after ten minutes instead of waiting four hours.
- SIDs and STARs appear as soon as you select them while X-Plane is connected. They used to stay hidden until something else changed the map, such as zooming out.
- Clicking an airport always opens it while X-Plane is connected; the click could silently do nothing before.
- The ruler measurement no longer comes back after a restart, and the right-click menu offers **Clear measurement** wherever you click once one exists.
- The flight strip follows your speed, altitude and vertical speed units instead of always showing knots, feet and feet per minute.
- The flight strip can no longer end up outside the window after changing window size or interface zoom.
- Switching the app back to English restores English map labels.
- Dropping a file outside a drop zone no longer replaces the app window, and Ctrl+F no longer takes over the shortcut in other apps.

## [2.2.1] - 2026-10-02

### Added

- **Start Anywhere** (formerly Drop Pin): place your aircraft anywhere on the map. The start options (on the ground, in the air, on a carrier or a frigate) now open right away so you can pick how you begin.

### Changed

- Airport search now tells you when nothing matches.
- Opening a flight plan file that can't be read now shows a clear message instead of doing nothing.
- Daylight on the globe is softer on the dark map, so land and sea keep their colours.

### Fixed

- If X-Dispatch's local data gets damaged, the app now rebuilds it by itself instead of failing to start.

## [2.2.0] - 2026-09-29

### Added

- Daylight planner in the flight plan builder.
- Satellite cloud overlay on the map, with Meteosat coverage for Europe. It fades out as you zoom in on an airport.
- The flight strip shows the NAV1 frequency after the course.
- The navaid popup shows the station's elevation.
- The aircraft list shows the version of add-on aircraft, including per-model files such as `version-777.txt`.
- Settings names your navigation data provider and flags an expired AIRAC cycle.
- Optional anonymous usage statistics. Nothing is sent unless you agree.

### Changed

- Downloads and updates come from dl.x-dispatch.app.
- Windows checks for updates every four hours.
- The planner's save status has its own row above **Save to X-Plane**.

### Fixed

- The map no longer moves when you select a SID, STAR or approach, or edit the plan you already have open.
- SID and STAR lines are drawn from their published legs.
- Custom navigation data is detected, and its AIRAC validity is worked out from the cycle number.
- Quitting the app is never delayed.

## [2.1.0] - 2026-09-27

### Added

- Animations across the app: dialogs and panels ease in and out, tabs crossfade, lists settle into place.
- The landing report slides in and counts up to your touchdown rate.
- Range rings sweep out from the selected airport, show compass ticks and resize in 15 minute steps.
- Right-click menus on scenery, plugin and aircraft entries.
- Add-on install progress on the Windows taskbar icon.
- A system notification when you land while the app is hidden, with a switch in Settings.

### Changed

- Redesigned flight strip: large primary readings, autopilot targets beside each label, and a small attitude indicator.
- Add-on enable and disable switches respond at once.
- Loading navigation data no longer freezes the interface.
- The map is smoother in flight and around busy airports.
- Add-on and aircraft scans stay responsive, and the aircraft list handles large hangars.

## [2.0.1] - 2026-09-26

### Fixed

- Installing scenery no longer edits `scenery_packs.ini`; the app asks you to start X-Plane once instead.
- Switching an add-on on or off no longer writes the Skunkcrafts updater's disabled flag.
- A disabled Global Airports entry stays disabled.
- Linux: the launch file is written next to the sim, and the Output folder is used only when it exists.

## [2.0.0] - 2026-09-26

### Added

- Flight planner (alpha): pick departure and arrival, auto-route on real airways with SIDs and STARs, cross the Atlantic on the current North Atlantic Tracks, and save straight to X-Plane as a `.fms` file.
- Flight recorder: every flight is recorded with its trail, a landing report with touchdown rate, a replay and a logbook.
- Airfield lighting: runway, taxiway and approach lights drawn from the airport data, including the sequenced flashers on final.
- Ground weather: rain, snow, fog and wind across the airport from the live METAR.
- X-Plane AI and TCAS traffic on the map with callsign and type.
- Your aircraft drawn at true size with shadow, label and navigation lights.
- Stands show operator type, size and airlines, with a hover card.
- Night on the globe: lit by the sun, with city lights after dark.
- Live weather tab in Explore.
- Click any navaid or plan waypoint for its frequency, bearing and distance from your aircraft.
- Clock widget with Zulu and local time.
- Flight setup: a conditions card that previews the sky for your time and weather, a weight and fuel gauge, and the add-on studio in the aircraft list.
- Add-on manager: move scenery packs across priority tiers and discard a pending order.

### Changed

- The flight strip shows the autopilot targets and the NAV1 course next to the live values.
- SID and STAR lists are filtered to the selected runway.
- Launch failures are explained in plain words instead of error codes.
- The map repaints less when idle, and the approach light animation is much lighter.

### Fixed

- Procedures are read correctly for every runway.
- Exported `.fms` files include the AIRAC cycle and pass X-Plane's checks.
- The plane tracker no longer disappears during scenery loads or when X-Plane stalls, and reconnects within seconds after an X-Plane restart.
- The title bar and alerts stay visible above full-screen dialogs.
- Windows: `Log.txt` is read correctly.
- SimBrief downloads keep the file extension for add-ons that need a tagged name.

## [1.9.2] - 2026-06-23

### Changed

- The website link in About points to x-dispatch.app.

## [1.9.1] - 2026-05-27

### Added

- macOS and Linux are told when a new release is out.
- Copy the flight setup to the clipboard for bug reports.

### Fixed

- Map and window errors while the app starts or closes.

## [1.9.0] - 2026-05-21

### Added

- Tune an airport frequency into COM1 or COM2 from the airport panel.
- Favourite airports and a home airport, with star and home markers on the map. The app can open your home airport at startup.
- ILS glide slope drawn in 3D.

### Fixed

- Tooltips are no longer cut off by the panel they sit in.
- Airport details with several words are kept whole, and the full location is shown.

## [1.8.3] - 2026-05-16

### Added

- Reopen the full SimBrief briefing from the compact panel.

### Changed

- Startup loading progress is more detailed.
- The support link is back in Settings → About.
- Cleaner wording in several languages.

### Fixed

- Switching VATSIM or IVAO off removes the pilots from the map.

## [1.8.2] - 2026-05-11

### Fixed

- A failure to start X-Plane (no permission, file not found) is shown in the launch dialog.
- The taxi route stays on top of airport markings.
- A map error when two layers loaded at the same moment.

## [1.8.1] - 2026-05-11

### Fixed

- A crash when two shortcuts in Custom Scenery pointed to the same folder.

## [1.8.0] - 2026-05-10

### Added

- Arrival mode: a taxi route from the landing runway to your gate.
- VATSIM sector overlays and ATC details per airport.
- Companion apps: start tools such as X-Plane Map Enhancement together with X-Plane, from a suggested list or your own entries.
- X-Plane log viewer in Settings, with search, an **Open Log.txt** button and a report dialog.
- SimBrief flight plan export to the aircraft folders you choose, from Settings or the briefing.
- Map style picker you can extend with your own styles.
- Custom title bar on Windows, Linux and macOS.
- ILS details per runway end.
- Airport codes are clickable across the app.
- Terrain elevation under the cursor.
- Command-line arguments are passed on to X-Plane.
- Windows shortcuts (`.lnk`) in Custom Scenery are followed.
- Pirate language.

### Changed

- Airport dots adapt to the basemap, with a halo ring.
- A warning when X-Plane needs administrator rights to start, checked before launch.
- The arrival gate dropdown is gone; your start position is the gate.

### Fixed

- 8.33 kHz frequencies are read correctly.
- Network requests time out instead of hanging the app.
- The gate selection and taxi route are kept after Launch.
- The arrival route starts at the rollout end of the landing runway.
- SimBrief export file names come from the flight plan, and names with adjacent dots are accepted again.
- A dead zone for clicks at steep map pitch.

## [1.7.0] - 2026-04-26

### Added

- Taxi routing: pick a gate and a runway and the route is found on the airport's taxi network. Drag the line to reroute it.
- The taxi route is exported for Follow the Greens style add-ons, with taxiway names and gate heading, and written on launch.
- Graphics tab in Settings with switches for surface detail, taxiway glow and the approach light animation.
- Support tab in Settings with a feedback form and a Discord link.
- Hints per operating system for file permission and file lock errors.

### Changed

- The livery grid scrolls row by row.
- Animations that kept the graphics card busy are off or throttled.

### Fixed

- A black screen when switching airports.
- Navigation layers disappearing after an airport switch.
- Loops in the taxi route.

### Removed

- The taxiway light animation and the FPS counter in the debug overlay.

## [1.6.1] - 2026-04-16

### Added

- Custom X-Plane launch arguments in Settings, with a list of the known ones.
- Click on the map to add points to a taxi route.
- Linux: AppImage builds, including arm64. The deb and rpm packages are gone.

### Changed

- Airport filters are grouped in one section.
- Taxiway lights have a softer glow.

### Fixed

- A damaged database is deleted and rebuilt instead of stopping the app.
- Content clipped in scrolling tables.

## [1.6.0] - 2026-03-24

### Added

- Runway start options: on approach at a chosen distance, or a glider tow.
- Air start, carrier and frigate starts from a dropped pin.

### Changed

- The launch dialog opens on the start tab and scrolls to the selected position.
- Taxiway lights are smaller, with a glow.

### Fixed

- Aircraft, plugins and liveries behind symlinks and junctions are found.
- One broken symlink no longer stops the scenery scan.
- The selected aircraft is remembered under its real type.

## [1.5.5] - 2026-03-22

No changes to the app.

## [1.5.4] - 2026-03-22

### Added

- Type coordinates for a dropped pin.
- Rescan buttons in the Scenery and Browser tabs; scenery added by hand is detected.
- Delete scenery from disk, with a confirmation.
- Drag range rings to resize them.
- Ctrl+F / Cmd+F focuses the airport search.
- Global Airports is a draggable row in the scenery list, and the list has a search bar.
- `xdispatch://` links open an airport in the app.
- Stars behind the globe.

### Changed

- Custom scenery airports resync much faster.
- The flight plan close button is on the left.

### Fixed

- Add-ons install when the temp folder and X-Plane are on different drives.
- Deleted scenery folders are skipped instead of shown as `???`, and stale entries are removed from `scenery_packs.ini`.
- New scenery is sorted into the right priority position.
- Drag and drop in the installer.
- Only one copy of the app can run at a time.
- Landmarks are no longer listed as airports.
- Loading a new flight plan clears the old route and recentres the map.

## [1.5.3] - 2026-03-18

### Added

- Interface zoom setting.
- The last livery is remembered per aircraft, and the last aircraft per type filter.

### Changed

- The flight plan open dialog starts in the current installation's FMS plans folder.

### Fixed

- Terrain warping, terrain errors on a style change and at low zoom.
- The launch dialog layout, and the add-on manager on narrow windows.

## [1.5.2] - 2026-03-16

### Added

- Several X-Plane installations, with the active one named in the window title.
- A setting for the idle orbit camera, off by default.

### Fixed

- Terrain disappearing after zooming out.
- Add-on and aircraft lists are rescanned each time their dialog opens.

## [1.5.1] - 2026-03-15

### Added

- Hillshade and contour lines, with a terrain shading switch in the toolbar.
- Map tiles are cached on disk.
- Idle orbit camera around the selected airport.
- An option to close the app after launching X-Plane.
- Loading screen in two phases with airport progress.
- Symlinked scenery packs in Custom Scenery are detected.
- The app version in the title bar, and a new app icon.

### Changed

- Click a selected gate, runway end or helipad again to deselect it.
- Windows and Linux downloads name their architecture.

### Fixed

- Fuel goes into the right tank on third-party aircraft.
- AI traffic `.acf` files are left out of the aircraft list.
- Liveries are found in aircraft folders with a backslash in the path.
- Terrain crashes on the globe.

### Removed

- The Networks tab.

## [1.5.0] - 2026-03-12

### Added

- Drop a pin on the map to start anywhere.
- Day and night line on the map.
- Range rings showing how far each aircraft category reaches.
- The last ten launches are saved; browse and restore them.
- VATSIM and IVAO traffic drawn as aircraft silhouettes.
- Environment controls in the weather dialog, with an altitude diagram.

### Changed

- New icon for your own aircraft.
- The flight strip is grouped, colour-coded and can be dragged.
- Aircraft list filters are remembered between sessions.

### Fixed

- Fuel tanks and payload on third-party aircraft and helicopters.
- Windows Steam: a launch dialog no longer appears when the app checks the X-Plane version.
- A stale livery after add-ons change.
- The selected procedure is cleared when the flight plan is removed.

## [1.4.1] - 2026-03-06

### Added

- Country and surface type airport filters.
- Newer Scenery Gateway releases of an airport are shown.
- The exact X-Plane version is detected.

### Fixed

- Aircraft files with Windows line endings or unnamed tanks are read.
- An `.acf` file is detected as an aircraft at any folder depth.
- 7z archives extract in the packaged app.
- Starting at a gate uses X-Plane's ramp start.
- Windows: a locked old database no longer blocks the app.

## [1.4.0] - 2026-03-03

### Added

- IVAO traffic, as an alternative to VATSIM.
- Weight, Balance & Fuel dialog with fuel per tank and payload stations.
- Weather customization with presets and a custom mode.
- A sun and moon arc for the chosen time.

## [1.3.2] - 2026-03-03

### Fixed

- A clear message when X-Plane sits in a protected folder the app cannot write to.
- Unknown lines in `Freeflight.prf` are kept.
- The order of `scenery_packs.ini` is kept.
- Bearings read 0 to 360 instead of -180 to 180.
- Crashes on unusual NOTAM, SIGMET and flight plan data.

## [1.3.1] - 2026-03-01

### Fixed

- SimBrief errors show the real reason, and tell you to generate a flight plan on simbrief.com first.
- Taxiway name labels.
- Crashes from terrain tiles, the vertical profile and unusual SimBrief data.

## [1.3.0] - 2026-03-01

### Added

- Live weather radar overlay.
- Taxiway name labels.
- Airport dot filters by type and custom scenery.
- Text size setting: small, medium or large.
- The flight setup is remembered between sessions.

### Changed

- Larger base text across the app.

### Fixed

- The app recovers from a database failure at startup.

## [1.2.1] - 2026-02-28

### Fixed

- Gates pointing the wrong way.
- Helipads have a square background with a heading mark.

## [1.2.0] - 2026-02-28

### Added

- The route is coloured by flight phase, with top of climb and top of descent markers and the alternate airport.
- The SimBrief dialog has vertical profile, navlog, performance and briefing tabs.

## [1.1.0] - 2026-02-27

### Added

- Add-on manager (alpha): scenery priority, a browser of installed aircraft, plugins and liveries, and an installer for ZIP, 7z and RAR archives by drag and drop or file picker.
- SimBrief flight plan import.
- A reconnect button for X-Plane.

### Fixed

- Seaplane bases and heliports are read.
- The plane marker is removed when X-Plane stops.
- Old flight data is cleared on reconnect.

## [1.0.0] - 2026-02-24

### Added

- Load a flight plan and see it on the map, with waypoints named from the navigation database.
- Follow mode for the plane tracker.
- Decoded METAR.
- Custom scenery airports have their own marker.
- Crash reporting, with a switch in Settings to turn it off.

### Changed

- Navigation data is cached, so it loads faster after the first start.
- New main layout: top bar, sidebar and compass.
- A start position is required before Launch, and the disabled button says why.

### Fixed

- SIDs, STARs and approaches are read more accurately.
- Map layers come back after a style change.
- Moving the map from the app no longer switches follow mode off.
- Routes and areas that cross the antimeridian.
- X-Plane airport IDs of up to seven characters are accepted.

## [0.9.4] - 2026-02-19

### Fixed

- The folder picker is more reliable.

## [0.9.3] - 2026-02-19

### Fixed

- Starting at a ramp uses exact coordinates.
- Your preferences in `Freeflight.prf` are kept.
- macOS: the app keeps working after you close its window and open it again.

## [0.9.2] - 2026-02-19

### Fixed

- Windows: the installed app starts.

## [0.9.1] - 2026-02-18

### Added

- Windows: automatic updates.
- Local time at the airport.
- Collapsible sidebar.
- About section in Settings, with the log and config locations.
- Seven more languages.

### Fixed

- Gates with the same name, older start positions and helipads start at the right place.

## [0.9.0] - 2026-02-13

### Added

- Live connection to X-Plane: your aircraft on the map and a flight strip with speed, altitude, vertical speed and height above ground.
- Real weather option.
- Steam installations are detected.

### Fixed

- Changing the map style keeps the open airport.
- Switching X-Plane installation reloads the data.
- Airport search puts ICAO matches first.
- Gates are easier to click.

## [0.8.0] - 2026-02-08

### Changed

- Airports are easier to click on the map, and terrain is off by default.

### Fixed

- Default liveries and aircraft with underscores in their name launch correctly.

## [0.7.0] - 2026-02-07

### Added

- Explore: discover airports and routes.
- Helipads, beacons and towers on the airport map.
- Unit preferences.

### Changed

- New look based on X-Plane's own interface.
- Airports load faster after the first start.

### Fixed

- Smooth pavement curves, airport lines, runway shoulders and taxiway signs.

## [0.6.1] - 2026-02-03

No changes to the app.

## [0.6.0] - 2026-02-02

### Added

- Cold and dark start, and a system time option.

## [0.5.3] - 2026-02-02

### Changed

- The menu bar is hidden.

## [0.5.2] - 2026-02-02

First public release.

[unreleased]: https://github.com/lyestarzalt/x-dispatch/compare/v2.35.0...HEAD
[2.35.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.34.0...v2.35.0
[2.34.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.33.0...v2.34.0
[2.33.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.32.0...v2.33.0
[2.32.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.31.0...v2.32.0
[2.31.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.30.0...v2.31.0
[2.30.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.29.0...v2.30.0
[2.29.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.28.0...v2.29.0
[2.28.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.27.0...v2.28.0
[2.27.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.26.0...v2.27.0
[2.26.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.25.0...v2.26.0
[2.25.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.24.0...v2.25.0
[2.24.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.23.0...v2.24.0
[2.23.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.22.0...v2.23.0
[2.22.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.21.0...v2.22.0
[2.21.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.20.0...v2.21.0
[2.20.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.19.0...v2.20.0
[2.19.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.18.0...v2.19.0
[2.18.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.17.0...v2.18.0
[2.17.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.16.0...v2.17.0
[2.16.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.15.0...v2.16.0
[2.15.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.14.0...v2.15.0
[2.14.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.8.2...v2.9.0
[2.8.2]: https://github.com/lyestarzalt/x-dispatch/compare/v2.8.1...v2.8.2
[2.8.1]: https://github.com/lyestarzalt/x-dispatch/compare/v2.8.0...v2.8.1
[2.8.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.7.0...v2.8.0
[2.7.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.4.3...v2.5.0
[2.4.3]: https://github.com/lyestarzalt/x-dispatch/compare/v2.4.2...v2.4.3
[2.4.2]: https://github.com/lyestarzalt/x-dispatch/compare/v2.4.1...v2.4.2
[2.4.1]: https://github.com/lyestarzalt/x-dispatch/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.3.1...v2.4.0
[2.3.1]: https://github.com/lyestarzalt/x-dispatch/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.2.1...v2.3.0
[2.2.1]: https://github.com/lyestarzalt/x-dispatch/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/lyestarzalt/x-dispatch/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/lyestarzalt/x-dispatch/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.9.2...v2.0.0
[1.9.2]: https://github.com/lyestarzalt/x-dispatch/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.8.3...v1.9.0
[1.8.3]: https://github.com/lyestarzalt/x-dispatch/compare/v1.8.2...v1.8.3
[1.8.2]: https://github.com/lyestarzalt/x-dispatch/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.5...v1.6.0
[1.5.5]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.4...v1.5.5
[1.5.4]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.3...v1.5.4
[1.5.3]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.2...v1.5.3
[1.5.2]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/lyestarzalt/x-dispatch/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/lyestarzalt/x-dispatch/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/lyestarzalt/x-dispatch/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/lyestarzalt/x-dispatch/compare/v0.9.4...v1.0.0
[0.9.4]: https://github.com/lyestarzalt/x-dispatch/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/lyestarzalt/x-dispatch/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/lyestarzalt/x-dispatch/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/lyestarzalt/x-dispatch/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/lyestarzalt/x-dispatch/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/lyestarzalt/x-dispatch/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/lyestarzalt/x-dispatch/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/lyestarzalt/x-dispatch/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/lyestarzalt/x-dispatch/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/lyestarzalt/x-dispatch/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/lyestarzalt/x-dispatch/compare/v0.5.1...v0.5.2
