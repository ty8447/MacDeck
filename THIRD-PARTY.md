# Parts made by others

| What | Licence |
|---|---|
| [Lucide](https://lucide.dev) icons in `app/src/icons.json` | ISC, text in `app/src/icons-LICENSE.txt` |
| Weather data of [Open-Meteo](https://open-meteo.com), read by the app when a weather key is used | CC BY 4.0, free for non-commercial use only |
| [OpenAction plugin catalogue](https://github.com/OpenActionAPI/plugins), read by the app when you open *Get plugins*; nothing of it is included | no licence stated |
| [KiCad libraries](https://www.kicad.org/libraries/license/): pictures of parts on the V4 board maker page, drawn from their 3D models | CC BY-SA 4.0, with KiCad's exception for designs |
| [Node.js](https://nodejs.org), fetched only if you ask for it | MIT and others |
| [Tauri](https://tauri.app), the frame of the app | MIT or Apache-2.0 |
| [arduino-pico](https://github.com/earlephilhower/arduino-pico) core, in the firmware file | LGPL-2.1 and others, see there |
| [Adafruit RA8875](https://github.com/adafruit/Adafruit_RA8875), in the firmware file | BSD, see there |
| [WiFiNINA](https://github.com/arduino-libraries/WiFiNINA), in the firmware file | LGPL-2.1 |
| [Arduino core for the ESP32](https://github.com/espressif/arduino-esp32) and ESP-IDF, in the V4 firmware file | LGPL-2.1, Apache-2.0 and others, see there |
| [Adafruit GFX](https://github.com/adafruit/Adafruit-GFX-Library), in the V4 firmware file | BSD, see there |

## Rust packages the app is built from

Not all of them end up in each version of the app. Their source and licence texts are on https://crates.io.

**(MIT OR Apache-2.0) AND Unicode-3.0**: unicode-ident 1.0.27, unicode-properties 0.1.5

**0BSD OR MIT OR Apache-2.0**: adler2 2.0.1

**Apache-2.0**: ab_glyph 0.2.33, ab_glyph_rasterizer 0.1.10, gethostname 1.1.0, owned_ttf_parser 0.25.3, sync_wrapper 1.0.3, tao 0.38.0

**Apache-2.0 / MIT**: fnv 1.0.7

**Apache-2.0 AND MIT**: dpi 0.1.2

**Apache-2.0 OR MIT**: async-channel 2.5.0, async-executor 1.14.1, async-io 2.6.0, async-lock 3.5.0, async-process 2.6.0, async-signal 0.2.15, async-task 4.8.0, atomic-waker 1.1.2, autocfg 1.5.2, bit-set 0.11.1, bit-vec 0.10.2, blocking 1.7.0, cargo_toml 1.0.1, chacha20 0.9.1, chacha20poly1305 0.10.1, concurrent-queue 2.5.0, const-oid 0.10.3, ctor 1.0.14, equivalent 1.0.3, event-listener 5.4.2, event-listener-strategy 0.5.4, fastrand 2.5.0, futures-lite 2.7.0, idna_adapter 1.2.2, indexmap 1.9.3, indexmap 2.15.0, kurbo 0.11.3, libappindicator 0.10.0, libappindicator-sys 0.10.0, link-section 0.19.4, muda 0.22.2, ntapi 0.4.3, parking 2.2.1, pin-project-lite 0.2.19, polling 3.12.0, poly1305 0.8.0, resvg 0.45.1, rustc-hash 2.1.4, simd_cesu8 1.2.1, simplecss 0.2.2, svgtypes 0.15.3, tauri 2.13.1, tauri-build 2.8.1, tauri-codegen 2.8.1, tauri-macros 2.8.1, tauri-plugin 2.8.1, tauri-plugin-autostart 2.7.0, tauri-plugin-dialog 2.9.0, tauri-plugin-fs 2.8.0, tauri-plugin-single-instance 2.5.5, tauri-runtime 2.13.1, tauri-runtime-wry 2.14.0, tauri-utils 2.11.1, usvg 0.45.1, utf8_iter 1.1.0, utf_types 1.0.0, uuid 1.29.3, window-vibrancy 0.8.1, wry 0.58.2, zeroize 1.9.2, zeroize_derive 1.5.0

**Apache-2.0 WITH LLVM-exception**: target-lexicon 0.13.5

**Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT**: linux-raw-sys 0.12.1, rustix 1.1.6, wasi 0.11.1+wasi-snapshot-preview1, wasip2 1.0.4+wasi-0.2.12, wit-bindgen 0.57.1

**Apache-2.0/MIT**: alsa 0.12.2, cesu8 1.1.0, dbus 0.9.12, dbus-tokio 0.7.6, libdbus-sys 0.2.7

**BSD-2-Clause**: arrayref 0.3.9

**BSD-2-Clause OR Apache-2.0**: serial2 0.2.40

**BSD-2-Clause OR Apache-2.0 OR MIT**: zerocopy 0.8.66, zerocopy-derive 0.8.66

**BSD-2-Clause OR MIT OR Apache-2.0**: mach2 0.4.3

**BSD-3-Clause**: alloc-no-stdlib 3.0.0, alloc-stdlib 0.3.0, jni-utils 0.1.1, subtle 2.6.1, tiny-skia 0.11.4, tiny-skia-path 0.11.4

**BSD-3-Clause AND MIT**: brotli 9.1.5

**BSD-3-Clause OR Apache-2.0**: moxcms 0.8.2, pxfm 0.2.2

**BSD-3-Clause OR MIT OR Apache-2.0**: num_enum 0.7.6, num_enum_derive 0.7.6

**BSD-3-Clause/MIT**: brotli-decompressor 6.4.2

**BSL-1.0**: clipboard-win 5.5.0, error-code 3.4.0

**CC0-1.0 OR MIT-0 OR Apache-2.0**: constant_time_eq 0.6.2, dunce 1.0.5

**ISC**: libloading 0.8.9, libloading 0.9.1

**MIT**: alsa-sys 0.6.1, android-build 0.1.4, atk 0.19.0, atk-sys 0.19.0, auto-launch 0.6.1, block2 0.5.1, block2 0.6.2, bytes 1.12.2, cairo-rs 0.22.11, cairo-sys-rs 0.22.9, cargo_metadata 0.23.1, cfb 0.14.0, cfg_aliases 0.2.2, color_quant 1.1.0, combine 4.6.10, core_maths 0.1.1, coremidi 0.9.2, coremidi-sys 3.2.1, crunchy 0.2.4, darling 0.24.1, darling_core 0.24.1, darling_macro 0.24.1, dashmap 5.5.3, dashmap 6.2.1, data-encoding 2.11.1, derive_more 2.1.1, derive_more-impl 2.1.1, dlopen2 0.8.2, dlopen2 0.9.0, dlopen2_derive 0.4.3, dom_query 0.30.0, embed-resource 3.0.12, endi 1.1.1, fax 0.2.7, float-cmp 0.9.0, fontconfig-parser 0.5.9, fontdb 0.23.0, gdk 0.19.0, gdk-pixbuf 0.22.11, gdk-pixbuf-sys 0.22.9, gdk-sys 0.19.0, gdkwayland-sys 0.19.0, gdkx11 0.19.0, gdkx11-sys 0.19.0, generic-array 0.14.7, gio 0.22.11, gio-sys 0.22.11, glib 0.22.11, glib-macros 0.22.11, glib-sys 0.22.11, gobject-sys 0.22.9, gtk 0.19.0, gtk-sys 0.19.0, gtk3-macros 0.19.0, http-body 1.1.0, http-body-util 0.1.5, hyper 1.13.1, hyper-util 0.1.22, ico 0.6.0, imagesize 0.13.0, infer 0.22.0, is-docker 0.2.0, is-wsl 0.4.0, javascriptcore-rs 2.1.0, javascriptcore-rs-sys 2.1.0, libm 0.2.16, libredox 0.1.25, libudev 0.3.0, libudev-sys 0.1.4, memoffset 0.9.1, midir 0.11.2, mio 1.2.6, new_debug_unreachable 1.0.6, nix 0.26.4, nix 0.31.4, objc-sys 0.3.5, objc2 0.5.3, objc2 0.6.5, objc2-core-bluetooth 0.2.2, objc2-encode 4.1.0, objc2-foundation 0.2.2, objc2-foundation 0.3.2, open 5.4.5, os_info 3.15.0, pango 0.22.9, pango-sys 0.22.11, phf 0.12.1, phf 0.14.0, phf_codegen 0.14.0, phf_generator 0.14.0, phf_macros 0.14.0, phf_shared 0.12.1, phf_shared 0.14.0, pico-args 0.5.0, plist 1.10.5, precomputed-hash 0.1.1, quick-xml 0.42.0, redox_syscall 0.5.18, redox_users 0.5.3, rfd 0.18.0, rgb 0.8.53, rustybuzz 0.20.1, schemars 0.8.22, schemars_derive 0.8.22, serde-xml-rs 0.8.2, simd-adler32 0.3.10, slab 0.4.12, smappservice-rs 0.1.3, soup3 0.9.0, soup3-sys 0.9.0, strict-num 0.1.1, strsim 0.11.1, synstructure 0.14.0, sysinfo 0.40.5, tauri-winres 0.3.7, tiff 0.11.3, tokio 1.54.2, tokio-stream 0.1.19, tokio-util 0.7.20, tower 0.5.3, tower-http 0.6.11, tower-layer 0.3.3, tower-service 0.3.3, tracing 0.1.45, tracing-attributes 0.1.32, tracing-core 0.1.37, try-lock 0.2.5, uds_windows 1.2.1, urlpattern 0.6.0, version-compare 0.2.1, vswhom 0.1.0, vswhom-sys 0.1.3, want 0.3.2, webkit2gtk 3.1.0, webkit2gtk-sys 3.1.0, webview2-com 0.39.1, webview2-com-macros 0.8.1, webview2-com-sys 0.39.1, winnow 1.0.5, winreg 0.56.0, x11 2.21.0, x11-dl 2.21.0, xml 1.4.0, xmlwriter 0.1.0, zbus 5.19.0, zbus_macros 5.19.0, zbus_names 4.3.5, zcheapstr 1.4.0, zip 9.9.0, zmij 1.0.23, zvariant 5.15.1, zvariant_derive 5.15.1, zvariant_utils 4.2.0

**MIT / Apache-2.0**: io-kit-sys 0.4.1

**MIT OR Apache-2.0**: aead 0.5.2, android_system_properties 0.1.7, anyhow 1.0.105, arboard 3.7.0, arrayvec 0.7.9, async-broadcast 0.7.2, async-recursion 1.2.0, async-trait 0.1.92, base64 0.21.7, base64 0.22.1, base64 0.23.1, bitflags 2.13.2, block-buffer 0.10.4, block-buffer 0.12.2, bluez-async 0.8.2, bluez-generated 0.4.0, bumpalo 3.20.4, camino 1.2.6, cargo-platform 0.3.3, cc 1.14.0, cfg-expr 0.20.11, cfg-if 1.0.5, chacha20 0.10.2, chrono 0.4.46, chrono-tz 0.10.4, cipher 0.4.4, cookie 0.18.4, core-foundation 0.10.1, core-foundation-sys 0.8.7, core-graphics 0.25.0, core-graphics-types 0.2.0, cpufeatures 0.2.17, cpufeatures 0.3.2, crc32fast 1.5.6, crossbeam-channel 0.5.17, crossbeam-utils 0.8.23, crypto-common 0.1.7, crypto-common 0.2.2, data-url 0.3.2, deranged 0.5.9, digest 0.10.7, digest 0.11.3, dirs 6.0.0, dirs 7.0.0, dirs-sys 0.5.0, displaydoc 0.2.7, dtoa 1.0.11, dyn-clone 1.0.20, either 1.19.0, embed_plist 1.2.2, enumflags2 0.7.12, enumflags2_derive 0.7.12, erased-serde 0.4.11, errno 0.3.15, euclid 0.22.14, fdeflate 0.3.7, field-offset 0.3.6, find-msvc-tools 0.1.18, flate2 1.1.11, form_urlencoded 1.2.3, futures 0.3.34, futures-channel 0.3.34, futures-core 0.3.34, futures-executor 0.3.34, futures-io 0.3.34, futures-macro 0.3.34, futures-sink 0.3.34, futures-task 0.3.34, futures-util 0.3.34, getrandom 0.2.17, getrandom 0.3.4, getrandom 0.4.4, gif 0.13.3, gif 0.14.2, glob 0.3.4, half 2.7.1, hashbrown 0.12.3, hashbrown 0.14.5, hashbrown 0.17.2, heck 0.5.0, hermit-abi 0.5.3, hex 0.4.3, hmac 0.12.1, html5ever 0.40.1, http 1.6.0, httparse 1.10.1, hybrid-array 0.4.16, iana-time-zone 0.1.65, iana-time-zone-haiku 0.1.2, idna 1.1.0, image 0.25.10, image-webp 0.2.5, inout 0.1.4, ipnet 2.12.3, itertools 0.14.0, itoa 1.0.19, jni 0.22.5, jni-macros 0.22.5, jni-min-helper 0.4.7, jni-sys 0.3.1, jni-sys 0.4.1, jni-sys-macros 0.4.1, js-sys 0.3.107, jsonptr 0.8.2, keyboard-types 0.8.3, libc 0.2.191, lock_api 0.4.14, log 0.4.35, markup5ever 0.40.0, mime 0.3.18, ndk 0.9.0, ndk-context 0.1.1, ndk-sys 0.6.0+11769913, num-conv 0.2.2, num-traits 0.2.19, once_cell 1.21.4, opaque-debug 0.3.1, ordered-stream 0.2.0, parking_lot 0.12.5, parking_lot_core 0.9.12, percent-encoding 2.3.2, piper 0.2.5, pkg-config 0.3.34, png 0.17.16, png 0.18.1, powerfmt 0.2.1, proc-macro-crate 3.5.0, proc-macro2 1.0.107, pure-rust-locales 0.8.2, quote 1.0.47, rand 0.10.5, rand_core 0.10.1, rand_core 0.6.4, regex 1.13.2, regex-automata 0.4.19, regex-syntax 0.8.12, reqwest 0.13.5, roxmltree 0.20.0, roxmltree 0.21.3, rrule 0.14.0, rustc_version 0.4.1, rustversion 1.0.23, scopeguard 1.2.0, semver 1.0.28, serde 1.0.230, serde-untagged 0.1.9, serde_core 1.0.230, serde_derive 1.0.230, serde_derive_internals 0.29.1, serde_json 1.0.157, serde_repr 0.1.21, serde_spanned 1.1.3, serde_with 3.25.0, serde_with_macros 3.25.0, serialize-to-javascript 0.1.2, serialize-to-javascript-impl 0.1.2, servo_arc 0.5.0, sha1 0.11.0, sha2 0.10.9, sha2 0.11.3, shlex 2.0.1, signal-hook-registry 1.4.9, simdutf8 0.1.5, siphasher 1.0.5, smallvec 1.16.6, socket2 0.6.7, stable_deref_trait 1.2.1, static_assertions 1.1.0, string_cache 0.11.0, string_cache_codegen 0.11.2, swift-rs 1.0.9, syn 2.0.119, syn 3.0.10, sys-locale 0.3.2, system-deps 7.0.8, system-deps 9.0.1, tao-macros 0.1.4, tempfile 3.27.0, tendril 0.5.1, thiserror 1.0.69, thiserror 2.0.21, thiserror-impl 1.0.69, thiserror-impl 2.0.21, time 0.3.55, time-core 0.1.9, time-macros 0.2.32, toml 1.2.3+spec-1.1.0, toml_datetime 1.1.3+spec-1.1.0, toml_edit 0.25.21+spec-1.1.0, toml_parser 1.1.7+spec-1.1.0, toml_writer 1.2.0+spec-1.1.0, tray-icon 0.27.0, ttf-parser 0.25.1, tungstenite 0.30.0, typed-path 0.13.0, typeid 1.0.3, typenum 1.20.1, unicode-bidi 0.3.18, unicode-script 0.5.9, unicode-segmentation 1.14.0, universal-hash 0.5.1, url 2.5.9, wasm-bindgen 0.2.130, wasm-bindgen-futures 0.4.80, wasm-bindgen-macro 0.2.130, wasm-bindgen-macro-support 0.2.130, wasm-bindgen-shared 0.2.130, wasm-streams 0.5.0, web-sys 0.3.107, web-time 1.1.0, web_atoms 0.3.0, weezl 0.1.12, windows 0.61.3, windows 0.62.2, windows-collections 0.2.0, windows-collections 0.3.2, windows-core 0.61.2, windows-core 0.62.2, windows-future 0.2.1, windows-future 0.3.2, windows-implement 0.60.2, windows-interface 0.59.3, windows-link 0.1.3, windows-link 0.100.0, windows-link 0.101.0, windows-link 0.2.1, windows-numerics 0.2.0, windows-numerics 0.3.1, windows-registry 0.6.1, windows-result 0.3.4, windows-result 0.4.1, windows-strings 0.4.2, windows-strings 0.5.1, windows-sys 0.101.0, windows-sys 0.45.0, windows-sys 0.52.0, windows-sys 0.61.2, windows-targets 0.42.2, windows-targets 0.52.6, windows-threading 0.1.0, windows-threading 0.2.1, windows-version 0.1.7, windows_aarch64_gnullvm 0.42.2, windows_aarch64_gnullvm 0.52.6, windows_aarch64_msvc 0.42.2, windows_aarch64_msvc 0.52.6, windows_i686_gnu 0.42.2, windows_i686_gnu 0.52.6, windows_i686_gnullvm 0.52.6, windows_i686_msvc 0.42.2, windows_i686_msvc 0.52.6, windows_x86_64_gnu 0.42.2, windows_x86_64_gnu 0.52.6, windows_x86_64_gnullvm 0.42.2, windows_x86_64_gnullvm 0.52.6, windows_x86_64_msvc 0.42.2, windows_x86_64_msvc 0.52.6, x11rb 0.13.2, x11rb-protocol 0.13.2

**MIT OR Apache-2.0 OR LGPL-2.1-or-later**: r-efi 5.3.0, r-efi 7.2.0

**MIT OR Apache-2.0 OR Zlib**: raw-window-handle 0.6.2, static_vcruntime 3.0.0, zune-core 0.4.12, zune-core 0.5.4, zune-jpeg 0.4.21, zune-jpeg 0.5.15

**MIT OR GPL-3.0-only**: unescaper 0.1.10

**MIT OR Zlib OR Apache-2.0**: miniz_oxide 0.8.9, miniz_oxide 0.9.1

**MIT/Apache-2.0**: bitflags 1.3.2, foreign-types 0.5.0, foreign-types-macros 0.2.4, foreign-types-shared 0.3.1, ident_case 1.0.1, java-locator 0.1.10, jni 0.19.0, jni 0.21.1, json-patch 5.0.0, process_path 0.1.4, quick-error 2.0.1, unicode-bidi-mirroring 0.4.0, unicode-ccc 0.4.0, unicode-vo 0.1.0, version_check 0.9.5, winapi 0.3.9, winapi-i686-pc-windows-gnu 0.4.0, winapi-x86_64-pc-windows-gnu 0.4.0

**MIT/Apache-2.0/BSD-3-Clause**: btleplug 0.11.8

**MPL-2.0**: cssparser 0.38.0, cssparser-macros 0.7.1, dtoa-short 0.3.5, option-ext 0.2.0, selectors 0.41.0, serialport 4.10.1

**Unicode-3.0**: icu_collections 2.4.0, icu_locale_core 2.4.0, icu_normalizer 2.4.0, icu_normalizer_data 2.4.0, icu_properties 2.4.0, icu_properties_data 2.4.0, icu_provider 2.4.0, litemap 0.8.3, potential_utf 0.1.6, tinystr 0.8.5, writeable 0.6.4, yoke 0.8.4, yoke-derive 0.8.4, zerofrom 0.1.8, zerofrom-derive 0.1.8, zerotrie 0.2.5, zerovec 0.11.9, zerovec-derive 0.11.7

**Unlicense OR MIT**: aho-corasick 1.1.5, byteorder 1.5.1, byteorder-lite 0.1.0, memchr 2.8.4, winapi-util 0.1.11

**Unlicense/MIT**: same-file 1.0.6, walkdir 2.5.1

**Zlib**: foldhash 0.2.0, slotmap 1.1.1, zlib-rs 0.6.9

**Zlib OR Apache-2.0 OR MIT**: bytemuck 1.25.2, dispatch2 0.3.1, objc2-app-kit 0.3.2, objc2-cloud-kit 0.3.2, objc2-core-data 0.3.2, objc2-core-foundation 0.3.2, objc2-core-graphics 0.3.2, objc2-core-image 0.3.2, objc2-core-location 0.3.2, objc2-core-text 0.3.2, objc2-exception-helper 0.1.1, objc2-io-kit 0.3.2, objc2-io-surface 0.3.2, objc2-quartz-core 0.3.2, objc2-security 0.3.2, objc2-service-management 0.3.2, objc2-ui-kit 0.3.2, objc2-uniform-type-identifiers 0.3.2, objc2-user-notifications 0.3.2, objc2-web-kit 0.3.2, tinyvec 1.13.3
