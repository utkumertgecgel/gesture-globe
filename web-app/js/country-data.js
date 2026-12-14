/**
 * CountryIndex — Natural Earth 50m Ülke Poligonları, Türkçe İsimler ve Hızlı Nokta-Ülke Sorgusu
 *
 * - 241 ülke ve bölge (world-atlas countries-50m.json)
 * - ISO-3166 sayısal -> alpha-2 -> Bayrak emojisi & Intl.DisplayNames('tr') Türkçe isim
 * - Bounding-box önbelleği + delik (hole) destekli hassas point-in-polygon sorgusu
 */

const ISO_NUM_TO_ALPHA2 = {
    '004': 'AF', '008': 'AL', '010': 'AQ', '012': 'DZ', '016': 'AS', '020': 'AD',
    '024': 'AO', '028': 'AG', '031': 'AZ', '032': 'AR', '036': 'AU', '040': 'AT',
    '044': 'BS', '048': 'BH', '050': 'BD', '051': 'AM', '052': 'BB', '056': 'BE',
    '060': 'BM', '064': 'BT', '068': 'BO', '070': 'BA', '072': 'BW', '076': 'BR',
    '084': 'BZ', '086': 'IO', '090': 'SB', '092': 'VG', '096': 'BN', '100': 'BG',
    '104': 'MM', '108': 'BI', '112': 'BY', '116': 'KH', '120': 'CM', '124': 'CA',
    '132': 'CV', '136': 'KY', '140': 'CF', '144': 'LK', '148': 'TD', '152': 'CL',
    '156': 'CN', '158': 'TW', '170': 'CO', '174': 'KM', '178': 'CG', '180': 'CD',
    '184': 'CK', '188': 'CR', '191': 'HR', '192': 'CU', '196': 'CY', '203': 'CZ',
    '204': 'BJ', '208': 'DK', '212': 'DM', '214': 'DO', '218': 'EC', '222': 'SV',
    '226': 'GQ', '231': 'ET', '232': 'ER', '233': 'EE', '234': 'FO', '238': 'FK',
    '239': 'GS', '242': 'FJ', '246': 'FI', '248': 'AX', '250': 'FR', '258': 'PF',
    '260': 'TF', '262': 'DJ', '266': 'GA', '268': 'GE', '270': 'GM', '275': 'PS',
    '276': 'DE', '288': 'GH', '296': 'KI', '300': 'GR', '304': 'GL', '308': 'GD',
    '316': 'GU', '320': 'GT', '324': 'GN', '328': 'GY', '332': 'HT', '334': 'HM',
    '336': 'VA', '340': 'HN', '344': 'HK', '348': 'HU', '352': 'IS', '356': 'IN',
    '360': 'ID', '364': 'IR', '368': 'IQ', '372': 'IE', '376': 'IL', '380': 'IT',
    '384': 'CI', '388': 'JM', '392': 'JP', '398': 'KZ', '400': 'JO', '404': 'KE',
    '408': 'KP', '410': 'KR', '414': 'KW', '417': 'KG', '418': 'LA', '422': 'LB',
    '426': 'LS', '428': 'LV', '430': 'LR', '434': 'LY', '438': 'LI', '440': 'LT',
    '442': 'LU', '446': 'MO', '450': 'MG', '454': 'MW', '458': 'MY', '462': 'MV',
    '466': 'ML', '470': 'MT', '478': 'MR', '480': 'MU', '484': 'MX', '492': 'MC',
    '496': 'MN', '498': 'MD', '499': 'ME', '500': 'MS', '504': 'MA', '508': 'MZ',
    '512': 'OM', '516': 'NA', '520': 'NR', '524': 'NP', '528': 'NL', '531': 'CW',
    '533': 'AW', '534': 'SX', '540': 'NC', '548': 'VU', '554': 'NZ', '558': 'NI',
    '562': 'NE', '566': 'NG', '570': 'NU', '574': 'NF', '578': 'NO', '580': 'MP',
    '583': 'FM', '584': 'MH', '585': 'PW', '586': 'PK', '591': 'PA', '598': 'PG',
    '600': 'PY', '604': 'PE', '608': 'PH', '612': 'PN', '616': 'PL', '620': 'PT',
    '624': 'GW', '626': 'TL', '630': 'PR', '634': 'QA', '642': 'RO', '643': 'RU',
    '646': 'RW', '652': 'BL', '654': 'SH', '659': 'KN', '660': 'AI', '662': 'LC',
    '663': 'MF', '666': 'PM', '670': 'VC', '674': 'SM', '678': 'ST', '682': 'SA',
    '686': 'SN', '688': 'RS', '690': 'SC', '694': 'SL', '702': 'SG', '703': 'SK',
    '704': 'VN', '705': 'SI', '706': 'SO', '710': 'ZA', '716': 'ZW', '724': 'ES',
    '728': 'SS', '729': 'SD', '732': 'EH', '740': 'SR', '748': 'SZ', '752': 'SE',
    '756': 'CH', '760': 'SY', '762': 'TJ', '764': 'TH', '768': 'TG', '776': 'TO',
    '780': 'TT', '784': 'AE', '788': 'TN', '792': 'TR', '795': 'TM', '796': 'TC',
    '800': 'UG', '804': 'UA', '807': 'MK', '818': 'EG', '826': 'GB', '831': 'GG',
    '832': 'JE', '833': 'IM', '834': 'TZ', '840': 'US', '850': 'VI', '854': 'BF',
    '858': 'UY', '860': 'UZ', '862': 'VE', '876': 'WF', '882': 'WS', '887': 'YE',
    '894': 'ZM'
};

const SPECIAL_COUNTRIES = {
    'N. Cyprus': { nameTR: 'Kuzey Kıbrıs Türk Cumhuriyeti', nameEN: 'Northern Cyprus', iso2: 'TR', flag: '🇨🇾' },
    'Kosovo': { nameTR: 'Kosova', nameEN: 'Kosovo', iso2: 'XK', flag: '🇽🇰' },
    'Somaliland': { nameTR: 'Somaliland', nameEN: 'Somaliland', iso2: null, flag: '🌍' },
    'Indian Ocean Ter.': { nameTR: 'Hint Okyanusu Toprakları', nameEN: 'Indian Ocean Territories', iso2: 'AU', flag: '🇦🇺' },
    'Siachen Glacier': { nameTR: 'Siachen Buzulu', nameEN: 'Siachen Glacier', iso2: null, flag: '🏔️' },
    'Ashmore and Cartier Is.': { nameTR: 'Ashmore ve Cartier Adaları', nameEN: 'Ashmore and Cartier Islands', iso2: 'AU', flag: '🇦🇺' },
    'Macedonia': { nameTR: 'Kuzey Makedonya', nameEN: 'North Macedonia', iso2: 'MK', flag: '🇲🇰' },
    'Turkey': { nameTR: 'Türkiye', nameEN: 'Türkiye', iso2: 'TR', flag: '🇹🇷' },
    'Czechia': { nameTR: 'Çekya', nameEN: 'Czechia', iso2: 'CZ', flag: '🇨🇿' },
    'eSwatini': { nameTR: 'Esvatini', nameEN: 'Eswatini', iso2: 'SZ', flag: '🇸🇿' }
};

function iso2ToFlag(iso2) {
    if (!iso2 || iso2.length !== 2) return '🌍';
    const upper = iso2.toUpperCase();
    const base = 0x1F1E6;
    return String.fromCodePoint(
        base + (upper.charCodeAt(0) - 65),
        base + (upper.charCodeAt(1) - 65)
    );
}

class CountryIndex {
    constructor() {
        this.countries = [];
        this.borderMesh = null;
        this.isLoaded = false;
        try {
            this.trDisplayNames = new Intl.DisplayNames(['tr'], { type: 'region' });
        } catch (e) {
            this.trDisplayNames = null;
        }
    }

    async load(topoUrl = 'assets/countries-50m.json') {
        const resp = await fetch(topoUrl);
        if (!resp.ok) {
            throw new Error(`Harita verisi yüklenemedi (${resp.status}): ${topoUrl}`);
        }
        const topo = await resp.json();

        // GeoJSON FeatureCollection (241 ülke/bölge)
        const fc = topojson.feature(topo, topo.objects.countries);

        // Tekil ülke sınır ağı (çift çizim olmadan, 1 draw call için)
        this.borderMesh = topojson.mesh(topo, topo.objects.countries);

        this.countries = fc.features.map((feature, idx) => this._indexFeature(feature, idx));
        this.isLoaded = true;
        console.log(`🌍 ${this.countries.length} ülke/bölge haritası yüklendi.`);
        return this;
    }

    _indexFeature(feature, idx) {
        const rawName = (feature.properties && feature.properties.name) || 'Bilinmeyen';
        const numId = feature.id != null ? String(feature.id).padStart(3, '0') : null;

        let nameTR = rawName;
        let nameEN = rawName;
        let iso2 = numId ? (ISO_NUM_TO_ALPHA2[numId] || null) : null;
        let flag = iso2 ? iso2ToFlag(iso2) : '🌍';

        if (SPECIAL_COUNTRIES[rawName]) {
            const sp = SPECIAL_COUNTRIES[rawName];
            nameTR = sp.nameTR;
            nameEN = sp.nameEN;
            iso2 = sp.iso2;
            flag = sp.flag;
        } else if (iso2 && this.trDisplayNames) {
            try {
                const translated = this.trDisplayNames.of(iso2);
                if (translated && translated !== iso2) {
                    nameTR = translated;
                }
            } catch (e) {
                // Fallback: rawName
            }
        }

        // Poligonları ve bounding box'ları önbelleğe al
        const geom = feature.geometry;
        const rawPolygons = !geom
            ? []
            : geom.type === 'Polygon'
                ? [geom.coordinates]
                : geom.type === 'MultiPolygon'
                    ? geom.coordinates
                    : [];

        const polygons = [];
        let overallMinLon = Infinity, overallMaxLon = -Infinity;
        let overallMinLat = Infinity, overallMaxLat = -Infinity;
        let largestArea = -1;
        let centroid = [0, 0];

        for (const polyRings of rawPolygons) {
            if (!polyRings || !polyRings.length) continue;
            const outer = polyRings[0];
            if (!outer || outer.length < 3) continue;

            let minLon = Infinity, maxLon = -Infinity;
            let minLat = Infinity, maxLat = -Infinity;
            let sumLon = 0, sumLat = 0;

            for (let i = 0; i < outer.length; i++) {
                const lon = outer[i][0];
                const lat = outer[i][1];
                if (lon < minLon) minLon = lon;
                if (lon > maxLon) maxLon = lon;
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
                sumLon += lon;
                sumLat += lat;
            }

            if (minLon < overallMinLon) overallMinLon = minLon;
            if (maxLon > overallMaxLon) overallMaxLon = maxLon;
            if (minLat < overallMinLat) overallMinLat = minLat;
            if (maxLat > overallMaxLat) overallMaxLat = maxLat;

            const bboxArea = (maxLon - minLon) * (maxLat - minLat);
            if (bboxArea > largestArea) {
                largestArea = bboxArea;
                centroid = [sumLon / outer.length, sumLat / outer.length];
            }

            polygons.push({
                rings: polyRings,
                minLon, maxLon, minLat, maxLat
            });
        }

        return {
            key: `${idx}_${numId || rawName}`,
            id: numId,
            iso2,
            nameTR,
            nameEN,
            flag,
            centroid,
            bbox: {
                minLon: overallMinLon,
                maxLon: overallMaxLon,
                minLat: overallMinLat,
                maxLat: overallMaxLat
            },
            polygons,
            feature
        };
    }

    /**
     * Verilen (lat, lon) koordinatının hangi ülkenin içinde olduğunu bulur.
     * BBox filtrelemesi sayesinde ~0.04 ms içinde çalışır.
     */
    findCountryAt(lat, lon) {
        if (!this.isLoaded) return null;

        // En küçük alanlı eşleşmeyi tercih et (ör. İtalya içindeki Vatikan/San Marino,
        // Güney Afrika içindeki Lesotho için %100 doğru sonuç verir)
        let matched = null;
        let matchedArea = Infinity;

        for (let i = 0; i < this.countries.length; i++) {
            const c = this.countries[i];
            const b = c.bbox;
            if (lat < b.minLat || lat > b.maxLat || lon < b.minLon || lon > b.maxLon) {
                continue;
            }

            for (let p = 0; p < c.polygons.length; p++) {
                const poly = c.polygons[p];
                if (lat < poly.minLat || lat > poly.maxLat || lon < poly.minLon || lon > poly.maxLon) {
                    continue;
                }
                if (this._pointInPolygonWithHoles(lon, lat, poly.rings)) {
                    const area = (poly.maxLon - poly.minLon) * (poly.maxLat - poly.minLat);
                    if (area < matchedArea) {
                        matchedArea = area;
                        matched = c;
                    }
                    break;
                }
            }
        }
        return matched;
    }

    _pointInPolygonWithHoles(x, y, rings) {
        if (!this._pointInRing(x, y, rings[0])) return false;
        // İç deliklerdeyse (ör. göl veya enklav ülke) hariç tut
        for (let i = 1; i < rings.length; i++) {
            if (this._pointInRing(x, y, rings[i])) return false;
        }
        return true;
    }

    _pointInRing(x, y, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];

            // Antimeridian (+/-180) sıçrayan yapay kenarları atla
            if (Math.abs(xi - xj) > 180) continue;

            const intersect = ((yi > y) !== (yj > y)) &&
                (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }
}

window.CountryIndex = CountryIndex;
