<div align="center">

# 🌍 GestureGlobe

**Real-Time Hand-Gesture Controlled 3D Interactive Earth Globe**

[![Three.js](https://img.shields.io/badge/Three.js-WebGL_60FPS-000000?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-GestureRecognizer_GPU-0097A7?style=flat-square&logo=google)](https://developers.google.com/mediapipe)
[![Natural Earth](https://img.shields.io/badge/Natural_Earth-50m_241_Countries-2563EB?style=flat-square)](https://www.naturalearthdata.com/)
[![Zero Build](https://img.shields.io/badge/Setup-Zero_Build_Local_Server-16A34A?style=flat-square)](#-quick-start)

[🇬🇧 English](#-english) · [🇹🇷 Türkçe](#-türkçe)

</div>

---

## 🇬🇧 English

**GestureGlobe** is a browser-based 3D interactive Earth explorer controlled entirely through real-time hand gestures via a standard webcam—with full mouse/wheel fallback.

Built around a **4K NASA Blue Marble** globe layered with **Natural Earth 1:50m country vectors (241 countries & territories)** and Google's GPU-accelerated **MediaPipe Tasks Vision `GestureRecognizer`**, it lets you navigate the planet effortlessly using a **virtual joystick**, zoom smoothly with thumb gestures, and **point with your index finger** to inspect and select any country on Earth in real time.

### ✨ Key Features

* **High-Detail 3D Earth Globe (3 Map Modes)**
  * **Satellite (Default):** 4K NASA Blue Marble diffuse texture, 2K topographic bump relief, ocean specular reflections, atmospheric Fresnel halo, and crisp 3D country borders.
  * **Political:** Dynamically rendered high-contrast 4K political atlas with distinct country fills and borders.
  * **Night:** 4K Earth city lights with luminous cyan country borders.
* **Index-Finger Country Selection (241 Countries & Territories)**
  * Point at any region on the globe to project a smoothed 3D surface reticle onto the Earth.
  * Real-time spherical raycasting → `(lat, lon)` → bounding-box culled, hole/enclave-aware point-in-polygon lookup (accurately resolves enclaves such as Lesotho, Cyprus / Northern Cyprus, Vatican, San Marino, etc.).
  * Instant border glow + translucent country fill + flag & localized country name preview; holding steady (~0.85s dwell ring) locks the selection.
* **Effortless Single-Hand Controls (Left & Right Hand Symmetric)**
  * **Virtual Joystick (`✋ Open Palm`):** Opening your hand anchors a dynamic deadzone ring wherever your arm is comfortable. Nudge slightly in any direction for smooth, continuous 360° rotation with a power speed curve (micro-precision near center, fast spin near outer edge)—no arm waving or ratcheting.
  * **Zero-Conflict Zoom (`👍` / `👎`):** Native MediaPipe `Thumb_Up` / `Thumb_Down` classes drive continuous 60 FPS zooming with zero occlusion issues or finger-pointing conflicts.
  * **Multi-Hand Guard:** Detects when two hands enter the camera frame simultaneously, halts motion safely, and displays a single-hand reminder banner.
* **60 FPS Performance Architecture**
  * Decoupled inference (~33 Hz GPU-delegated MediaPipe) and WebGL render loop (60 Hz delta-time `dt` animation).
  * **One-Euro adaptive filtering** eliminates pointer jitter while holding still over small countries while staying snappy during fast movement.
  * Single draw-call merged `THREE.LineSegments` for all 1:50m world borders and dirty-flagged canvas highlights (zero per-frame texture redraws).
  * Fully self-contained local assets (`vendor/` + `assets/`)—instant startup with no external CDN failures.

### 🖐️ Gesture Controls

| Gesture | Action | Behavior |
| :--- | :--- | :--- |
| ☝️ **Index Finger** (`Pointing_Up`) | **Select Country** | Freezes globe, projects laser cursor onto 3D Earth, highlights hovered country & displays its name; hold ~0.85s to pin selection |
| ✋ **Open Palm** (`Open_Palm`) | **Virtual Joystick Rotate** | Dynamic anchor deadzone; nudge gently right/left/up/down for smooth continuous rotation |
| 👍 **Thumb Up** (`Thumb_Up`) | **Zoom In** | Smooth continuous zoom toward Earth |
| 👎 **Thumb Down** (`Thumb_Down`) | **Zoom Out** | Smooth continuous zoom away from Earth |
| ✊ **Closed Fist** (`Closed_Fist`) | **Brake / Stop** | Instantly halts globe motion |
| ⚠️ **Two Hands** | **Safety Pause** | Pauses controls and prompts to use a single hand (left or right) |

> **Mouse Fallback:** Drag to rotate, scroll wheel to zoom, hover to preview countries, and click to select/pin—works even without a webcam.

### 🏗️ System Architecture

```text
Webcam (480x360 @ 30fps)
        │
        ▼
MediaPipe GestureRecognizer (GPU Delegate, numHands: 2, ~33 Hz)
        │  21 Landmarks + Native Gesture Classes
        ▼
GestureClassifier (2D Aspect-Corrected Geometry + One-Euro Filter)
        │  open_palm (Joystick) | point (Reticle) | thumb_up/down (Zoom) | fist | two_hands
        ▼
GlobeController (Three.js 60 FPS Delta-Time Loop)
  ├── 4K Blue Marble / Night / Political Atlas + 2K Bump + Specular
  ├── Natural Earth 50m Borders (Single Draw-Call LineSegments)
  ├── Raycaster -> (lat, lon) -> CountryIndex (241 Polygons, Hole/Enclave Aware)
  └── Dynamic Glowing Country Highlight + 3D Surface Reticle
```

### 🚀 Quick Start

#### Requirements
* Any modern browser with WebGL2 support (Chrome, Edge, Firefox)
* Python 3.8+ (only for the local static server—zero pip packages required to run the web app)
* Webcam (optional; mouse controls work out of the box)

#### Run Locally

```bash
git clone https://github.com/utkumertgecgel/gesture-globe.git
cd gesture-globe/web-app
python serve.py
```

Open **`http://localhost:8090`** in your browser and allow camera access.

> `serve.py` registers explicit MIME types for `.mjs` (`application/javascript`) and `.wasm` (`application/wasm`) so MediaPipe Tasks Vision loads reliably on Windows, macOS, and Linux.

### 📁 Project Structure

```text
gesture-globe/
├── web-app/
│   ├── index.html                  # Main application UI & HUD
│   ├── serve.py                    # MIME-safe local HTTP server (port 8090)
│   ├── css/
│   │   └── styles.css              # High-FPS dark space HUD styling
│   ├── js/
│   │   ├── country-data.js         # Natural Earth 50m loader, Turkish/ISO names, point-in-polygon index
│   │   ├── globe-controller.js     # Three.js 4K Earth, borders, highlights, raycasting & 60 FPS loop
│   │   ├── hand-tracker.js         # GPU MediaPipe GestureRecognizer, smart camera picker & joystick HUD
│   │   ├── gesture-classifier.js   # One-Euro filter, virtual joystick, 2D hybrid gesture state machine
│   │   └── ui-overlay.js           # HUD coordinator, dwell-selection & map style switcher
│   ├── assets/                     # Bundled 4K Earth textures & Natural Earth 50m TopoJSON
│   ├── vendor/                     # Bundled Three.js & MediaPipe Tasks Vision WASM + model
│   └── collect.html                # Custom landmark dataset collection tool (v1)
├── training/                       # Legacy v1 PyTorch experiments (MLP, 1D-CNN, LSTM + ONNX export)
├── docs/                           # Original BLMS431 academic report (LaTeX & PDF)
└── README.md
```

### 🧪 Legacy Deep Learning Experiments (`training/`)

The repository also retains the original **BLMS431 Advanced Deep Learning** course experiments in `training/`, comparing **MLP**, **1D-CNN**, and **Bidirectional LSTM** architectures on custom MediaPipe landmark vectors with ONNX export. In v2, the live web application upgraded from that 3-class prototype to Google's GPU-accelerated MediaPipe `GestureRecognizer` combined with 4K mapped cartography, virtual joystick navigation, and real-time 241-country picking.

---

## 🇹🇷 Türkçe

**GestureGlobe**, standart bir web kamerası üzerinden gerçek zamanlı el hareketleriyle kontrol edilen (ve tam fare desteğine sahip) tarayıcı tabanlı 3 boyutlu interaktif bir dünya küresi uygulamasıdır.

**4K NASA Blue Marble** uydu haritası, **Natural Earth 1:50m (241 ülke ve bölge)** vektör sınırları ve GPU hızlandırmalı **MediaPipe Tasks Vision `GestureRecognizer`** üzerine kurulu bu sistemde; **sanal joystick** ile dünyayı zahmetsizce döndürebilir, başparmak hareketleriyle pürüzsüz yakınlaşıp uzaklaşabilir ve **işaret parmağınızla** küre üzerindeki herhangi bir ülkeyi seçerek ismini ve sınırlarını anlık olarak görebilirsiniz.

### ✨ Öne Çıkan Özellikler

* **Yüksek Detaylı 3D Dünya Küresi (3 Harita Modu)**
  * **Uydu (Varsayılan):** 4K NASA Blue Marble haritası, 2K topografi kabartma (bump), okyanus parlaması (specular), atmosferik Fresnel ışığı ve net 3D ülke sınırları.
  * **Siyasi:** 241 ülkeyi yüksek kontrastlı atlas tonlarıyla ve belirgin sınırlarla gösteren 4K siyasi harita.
  * **Gece:** 4K gece şehir ışıkları ve parlayan camgöbeği ülke sınırları.
* **İşaret Parmağıyla Ülke Seçimi (241 Ülke & Bölge)**
  * Parmağınızı kürede herhangi bir yere yönelttiğinizde 3D yüzey hedef halkası ve lazer imleç anlık olarak ülkeyi tespit eder.
  * Gerçek zamanlı ışın izleme (raycasting) → `(enlem, boylam)` → bounding-box filtreli ve enklav/delik destekli nokta-poligon sorgusu (Lesotho, Kıbrıs / KKTC, Vatikan, San Marino gibi küçük/iç içe ülkeler dâhil).
  * Üzerine gelinen ülkenin sınırları anında parlar, bayrak ve Türkçe ismi görünür; ~0,85 sn sabit beklendiğinde bekleme halkası dolarak seçimi altın rengiyle sabitler.
* **Zahmetsiz Tek El Kontrolleri (Sağ & Sol El Tam Simetrik)**
  * **Sanal Joystick (`✋ Açık Avuç`):** Elinizi rahat ettiğiniz noktada açtığınızda o konum merkez (durma halkası) olur. Hafifçe sağa/sola/yukarı/aşağı tutarak kolunuzu yormadan 360° kesintisiz dönüş yapabilirsiniz.
  * **Çakışmasız Zoom (`👍` / `👎`):** MediaPipe'ın yerleşik `Thumb_Up` / `Thumb_Down` sınıfları ile 60 FPS sürekli yakınlaştırma ve uzaklaştırma — işaret parmağıyla asla karışmaz.
  * **Çift El Koruması:** Kameraya aynı anda 2 el girdiğinde hareketi durdurur ve tek el uyarısı gösterir.
* **60 FPS Akıcı Mimari**
  * 3D WebGL render döngüsü (60 FPS delta-time) ile GPU el takibi (~33 Hz) birbirinden ayrılmıştır.
  * **One-Euro uyarlanabilir filtresi**, küçük ülkeleri hedeflerken el titremesini sönümler, hızlı hareketlerde gecikme oluşturmaz.
  * Tüm 4K dokular, 50m harita verisi ve MediaPipe WASM/model dosyaları yerelde paketlidir — harici CDN bağımlılığı olmadan anında açılır.

### 🖐️ El Hareketleri

| Hareket | İşlev | Davranış |
| :--- | :--- | :--- |
| ☝️ **İşaret Parmağı** | **Ülke Seç & Gör** | Küreyi sabitler, lazer imleç ile ülkenin sınırlarını parlatıp Türkçe ismini gösterir (~0,85 sn bekleyince sabit seçer) |
| ✋ **Açık Avuç** | **Sanal Joystick Dönüş** | Dinamik merkez halkası; hafifçe sağ/sol/yukarı/aşağı tutarak kesintisiz ve akıcı döndürür |
| 👍 **Başparmak Yukarı** | **Yakınlaş** | Küreye doğru kesintisiz yakınlaşır |
| 👎 **Başparmak Aşağı** | **Uzaklaş** | Küreden kesintisiz uzaklaşır |
| ✊ **Yumruk** | **Durdur (Fren)** | Kürenin hareketini anında durdurur |
| ⚠️ **İki El** | **Güvenlik Uyarısı** | Hareketi duraklatır ve sağ veya sol tek el kullanmanızı ister |

> **Fare Desteği:** Sürükleyerek döndürme, tekerlekle yakınlaştırma, üzerine gelince ülke önizleme ve tıklayarak seçme kamerasız da çalışır.

### 🚀 Kurulum ve Çalıştırma

Web uygulamasını çalıştırmak için ek Python paketi kurmanıza gerek yoktur:

```bash
git clone https://github.com/utkumertgecgel/gesture-globe.git
cd gesture-globe/web-app
python serve.py
```

Ardından tarayıcıda **`http://localhost:8090`** adresini açıp kamera izni vermeniz yeterlidir.

---

## 👤 Author / Geliştirici

**Utku Mert Geçgel** — Computer Engineering, Istanbul Gedik University  
GitHub: [@utkumertgecgel](https://github.com/utkumertgecgel)

## 📄 License / Lisans

MIT License — feel free to explore, fork, and build upon it.
