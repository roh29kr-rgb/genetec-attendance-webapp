# 제너텍 통합 출퇴근·현장일지 (v1.0.0)

제너텍(주) 본사·공장·지사·현장(최대 50개 사업장) 직원용 모바일 웹앱.
**① 개인별 출퇴근 ② 장비투입 ③ 금일작업 ④ TBM 일지**를 기록하고, 허위 출퇴근을 서버에서 걸러 내며, 사업장별·기간별·명단별 집계와 CSV/XLSX 다운로드를 제공합니다.

- 앱 여는 파일: `index.html` (정적 파일만으로 동작, 설치·서버비 0원)
- 서버: `backend/Code.gs` (Google Apps Script + Google Sheets + Google Drive)
- 사용 설명서: [`배포-운영-가이드.md`](배포-운영-가이드.md)

## 두 가지 모드

| 모드 | 저장 위치 | 언제 |
|---|---|---|
| **즉시 체험(데모)** — 기본값 | 이 브라우저의 localStorage (`gt_att_demo_db_v1`) | 서버 설정 전, 대표님 아침 체험용. 가상 사업장 8·가상 직원 5명 |
| **실연동** | Google 스프레드시트 7시트 + Google 드라이브(사진) | [서버 연결 설정]에 Apps Script `/exec` URL 입력 후 |

두 모드는 **같은 API 동작·같은 검증 규칙**을 씁니다. 데모 서버(`js/demo-server.js`)는 `backend/Code.gs`의 규칙(서버 시각, 하버사인, 기기 바인딩, 중복/역순 차단, 감사로그, 50개 한도)을 브라우저에서 그대로 흉내 냅니다.

## 데모 계정 (가상 데이터만 — 실제 직원 정보 없음)

| 구분 | 사번 | PIN | 이름 | 허용 사업장 |
|---|---|---|---|---|
| 관리자 | `A0001` | `9001` | 관리자(데모) | 전체 8곳 |
| 근로자 | `W1001` | `1001` | 홍길동 | SITE-A 해운대센텀 현장, HQ 본사 — **오늘 출근 전** |
| 근로자 | `W1002` | `1002` | 김영수 | FAC-01 양산공장 — 오늘 근무 중 |
| 근로자 | `W1003` | `1003` | 이민수 | SITE-B 마곡MICE, SITE-C 용인FAB — 오늘 반경외(경고) 기록 |
| 근로자 | `W1004` | `1004` | 박지훈 | HQ 본사, BR-SEOUL 서울지사 — 오늘 근무 중 |

데모 사업장 8곳: `HQ` 본사 · `FAC-01` 양산공장 · `BR-SEOUL` 서울지사 · `SITE-A` 해운대센텀 현장 · `SITE-B` 마곡MICE 현장 · `SITE-C` 용인FAB 현장(반경외 **차단**) · `SITE-D` 송도바이오 현장 · `SITE-E` 창원방음벽 현장.
데모의 과거 12일 기록(일요일 제외)은 고정 씨드(20261228)로 매번 같게 생성되며, "오늘" 기록의 시각은 **현재 시각 이전**으로만 만들어집니다.

## 기능 요약

### 근로자 모드 (본인 출퇴근만)
- 허용 사업장 선택 → GPS 위치 확인(반경 안/밖 미리보기) → 현장 사진(선택, `capture="user"` 카메라) → 메모 → **출근/퇴근 등록**
- `내 기록`(읽기 전용, 최근 60건), `내 정보`(PIN 변경·테마·로그아웃)
- 화면에 관리자 메뉴·다운로드가 없고, 직접 주소를 입력하거나 API를 호출해도 서버가 `FORBIDDEN`으로 거부

### 관리자 모드
- **대시보드**: 오늘 출근/반경외/지각/장비 대수/금일작업/TBM 작성률, 사업장별 현황, 최근 활동, 빠른 등록
- **4대 기록**: 탭(출퇴근/장비투입/금일작업/TBM일지), 사업장·기간(오늘/주/월/전체/직접)·검색 필터, 승인·반려·수정(사유 필수)·삭제(사유 필수)
- **집계·다운로드**: 사업장·기간·명단 조합 → KPI 6종 + 사업장별/직원별 요약 → **XLSX(7시트)·CSV(UTF-8 BOM)·인쇄용 리포트(A4)**
- **사업장 관리**: 최대 50곳 CRUD(50/50이면 추가 버튼 비활성 + 경고), 활성/비활성, 좌표(현재 위치로 채우기), 반경 20~2000m, 반경외 경고/차단, 출근 기준시각
- **직원 관리**: 사번·성명·권한·소속/허용 사업장·상태, PIN 초기화(임시 PIN 1회 표시·감사로그에 PIN 미기록), 기기 초기화
- **감사로그**: 작업유형/기간/검색 필터, 이전값 → 변경값·사유·수정자·서버시각. 수정·삭제 기능 없음
- **설정**: 서버 연결(데모↔실연동, 연결 테스트), 내 PIN 변경, 테마, 데모 데이터 초기화

### 화면
- 제너텍 네이비 `#0F2744` + 골드 `#C6A15B`, 390px 모바일 하단 탭바 / 1024px 이상 PC 좌측 사이드바
- 라이트·다크 모드, 큰 터치 버튼(주요 버튼 ≥ 48px: 출근 버튼 64px, 칩 48px, 입력 48px, 하단탭 66px)
- PWA manifest + 아이콘(192/512/maskable/apple-touch) → "홈 화면에 추가"

## 허위 출퇴근 방지 설계 (서버 코드 위치)

| 통제 | 데모(`js/demo-server.js`) | 실연동(`backend/Code.gs`) |
|---|---|---|
| 서버 시각 강제 | `doClockIn` — `new Date()`만 사용(요청에 시각 없음) | `doClockIn_`, `doClockOut_` |
| GPS 하버사인 | `GA.util.judgePosition` + 서버 재계산 | `haversine_`, `judgePosition_` |
| 1인 1기기 | `deviceCheck` — 첫 출근 바인딩, 불일치 시 `DEVICE_MISMATCH` + 감사로그 | `deviceCheck_` |
| 사진 증빙 | data URL(압축 JPEG) → 기록에 저장 | `savePhoto_` → Drive 비공개 저장 + URL |
| 중복/역순 | `ALREADY_CLOCKED_IN`, `NO_CLOCK_IN`, `ALREADY_CLOCKED_OUT` | 동일 |
| 반경외 정책 | `정상` / `반경외(경고)`(기록) / `반경외(차단)`(거부) | 동일 |
| 감사로그 | `logAudit` — 수정/삭제/승인/반려/기기/PIN 등 추가만 | `audit_` + 감사로그 시트 보호 |
| PIN 해시 | 데모 전용 해시(평문 미저장) | **SHA-256 + 직원별 랜덤 솔트** (`Utilities.computeDigest`) |
| 세션 | 토큰 12h(브라우저 DB) | 32자리 랜덤 토큰, `CacheService` 6h TTL(1h 미만 시 연장) |
| 로그인 잠금 | 5회 실패 → 10분 | 5회 실패 → 10분 (`CacheService`) |
| 동시 쓰기 | — (단일 브라우저) | `LockService` (`withLock_`), `WRITE_ACTIONS`만 |
| CORS | — | POST `text/plain` 단순 요청(사전요청 없음) + `doGet` JSONP ping |

## API (`{action, token, payload}` → `{ok, data, error, serverTime}`)

`ping`, `login`, `logout`, `me`, `changePin`, `getBootstrap`, `getMyRecords`, `clockIn`, `clockOut`,
`getRecords`, `listSites`, `saveSite`, `deleteSite`, `listEmployees`, `saveEmployee`, `resetPin`, `resetDevice`,
`saveEquipment`, `saveWork`, `saveTbm`, `updateAttendance`, `setApproval`, `deleteRecord`, `getAuditLog`, `resetDemo`(데모 전용).

- `getRecords`·`listSites`·`saveSite`·`deleteSite`·`listEmployees`·`saveEmployee`·`resetPin`·`resetDevice`·
  `saveEquipment`·`saveWork`·`saveTbm`·`updateAttendance`·`setApproval`·`deleteRecord`·`getAuditLog` → **관리자 전용**
- `clockIn`·`clockOut`·`getMyRecords` → 세션 직원 본인만 (요청의 사번은 신뢰하지 않음)

## 파일 구성

```
index.html · styles.css · manifest.webmanifest · icons/
app.js                 부팅·로그인·셸(상단바/사이드바/하단탭)·라우터·서버 설정
js/core.js             KST 시간·Haversine·설정/세션/기기 토큰·서버시계·API 파사드·CSV·XLSX(ZIP 직접 생성)·아이콘
js/demo-server.js      데모 서버 + 시드 데이터
js/live-server.js      Apps Script fetch 클라이언트(+JSONP ping)
js/ui.js               토스트·모달·확인창·사진 압축·위치·서명 패드·배지
js/worker.js           근로자 화면
js/admin.js            관리자 대시보드·4대 기록·입력 폼·승인/삭제
js/admin-manage.js     사업장·직원·감사로그·집계/다운로드/인쇄·설정
backend/Code.gs        ★ Apps Script 백엔드 (doGet/doPost, setupSheets, resetAdminPin)
backend/appsscript.json
배포-운영-가이드.md
tests/                 verify_ui.py · verify_gas.py · mock-gas.js · gas_scenario.js · 결과 JSON · downloads/ (내부 작업 폴더에만 보관 — 공개 저장소 제외)
screenshots/           주요 화면 PNG 15장 (내부 작업 폴더에만 보관 — 공개 저장소 제외)
samples/               다운로드 샘플 (CSV 2종, XLSX 1종) (내부 작업 폴더에만 보관 — 공개 저장소 제외)
```

### 주요 화면 캡처 (`screenshots/`)
| 파일 | 내용 |
|---|---|
| `01_근로자_출퇴근.png` | 근로자 모드 — 근무 중, 반경외 경고 기록, GPS 반경 검증 |
| `02_관리자_대시보드.png` | 관리자 모드 — 오늘 KPI·사업장별 현황(390px) |
| `03_TBM_장비_작업_입력.png` / `03a_TBM_입력_상단.png` | TBM 일지 작성 — 위험성평가·안전대책·보호구·참석·서명 패드 |
| `04_PC_집계_다운로드.png` | PC(1440px) 집계·다운로드 — 필터·KPI·CSV/XLSX/인쇄 |
| `05`~`15` | 내 기록, 사업장 관리, 기기 불일치 차단, 로그인, 임시 PIN, 직원 관리, 감사로그, PC 대시보드·기록·다크 모드 |

## 자동 검증

### 1) UI 전체 흐름 — `tests/verify_ui.py` (headless Chromium)
```bash
LD_LIBRARY_PATH=/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/.apt/root/lib/x86_64-linux-gnu \
  python3 회사/출퇴근-현장일지-웹앱/tests/verify_ui.py
```
**결과: 119 / 119 통과** (`tests/ui_results.json`)
- 근로자: 로그인 → GPS 정상/반경외 경고 미리보기 → 출근 → 중복 출근 차단 → 기기 불일치 차단 → 퇴근 → 내 기록/내 정보 → 관리자 주소·API 차단
- 관리자: 대시보드 → 사업장/기간/검색 필터 → 장비투입 등록·수정(사유)·승인·삭제 → 금일작업 등록·수정 → TBM 작성(서명 패드·서명 미체크 거부) → 출퇴근 수정(퇴근시각 보정)·승인·반려 → 사업장 추가/수정/비활성/삭제·**50개 한도(51번째 거부)** → 직원 추가(임시 PIN 1회)·PIN 초기화·기기 초기화 → 감사로그(수정·삭제·기기불일치·기기초기화·PIN초기화, 읽기 전용) → 집계 필터·CSV(UTF-8 BOM)·XLSX(openpyxl로 7시트 파싱)·인쇄 HTML → PC 1440px·다크 모드
- 지표: **pageerror 0 · 콘솔 오류 0 · 모든 화면 가로 넘침 0px** · 터치 최소 높이(출근 64 / 입력 48 / 칩 48 / 하단탭 66 / 주요버튼 48px)

### 2) 백엔드 로직 — `tests/verify_gas.py` (Code.gs를 Apps Script 모의 객체 위에서 실행)
```bash
LD_LIBRARY_PATH=/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/.apt/root/lib/x86_64-linux-gnu \
  python3 회사/출퇴근-현장일지-웹앱/tests/verify_gas.py
```
**결과: 75 / 75 통과** (`tests/gas_results.json`)
- `setupSheets` 7시트 생성·감사로그 시트 보호·A0001 생성·PIN 해시 저장(평문 0)
- 로그인 실패 5회 잠금, 근로자 `FORBIDDEN`(조회·장비·감사로그·삭제)
- 하버사인 250m → `반경외(경고)`, 차단 현장 200m → `OUT_OF_RANGE_BLOCKED`
- Drive 사진 저장 URL, 서버 시각 형식, 기기 신규등록/불일치 차단, 중복 출근·중복 퇴근·출근 없는 퇴근 차단
- 관리자 수정 사유 필수·역순 시각 거부·승인/반려·삭제 전 원본 보존·PIN 값 감사로그 미기록·기기 초기화
- 사업장 50개 한도(51번째 `SITE_LIMIT`)·사용 중 사업장 삭제 차단
> `mock-gas.js`의 `Utilities.computeDigest`는 테스트용 모의 해시입니다. 실제 Apps Script에서는 같은 호출로 진짜 SHA-256이 계산됩니다. 나머지 시트·캐시·드라이브·락 동작은 Code.gs가 쓰는 메서드만 최소 구현한 것입니다.

## 배포 (GitHub Pages 라이브 · 2026-12-28)

- **라이브 주소**: <https://roh29kr-rgb.github.io/genetec-attendance-webapp/>
- 공개 저장소: `roh29kr-rgb/genetec-attendance-webapp` — `main`과 `gh-pages` 브랜치에 같은 커밋을 올려 `root`에서 배포합니다.
- 공개 저장소에는 앱 정적 파일과 `backend/`, 안내 문서만 올립니다. `tests/`·`screenshots/`·`samples/` 내부 검증 산출물은 `.gitignore`로 제외했습니다.
- 배포용 zip: `회사/genetec-attendance-webapp-v1.zip` (앱 파일 + backend + 가이드, root에 `index.html`)
- **`roh29kr-rgb/genetec-homepage` 저장소는 건드리지 않았습니다.**

## 알려진 한계·메모
- 휴대폰 위치 스푸핑 앱은 100% 차단 불가 → 사진·기기 바인딩·반경외 표시·감사로그로 억제(반경외 빈번 직원은 관리자 확인).
- TBM 서명은 작성자 1인 서명 패드 + 참석자 전원 확인 체크 방식(참석자별 개별 서명은 v2 후보).
- 실연동 모드의 사진은 Drive 비공개 파일 → 앱에서는 "사진 보기" 링크(회사 계정 로그인 브라우저에서 열림).
- 실연동 모드의 실제 Google 통신은 이 작업 환경에서 실행할 수 없어, Code.gs 로직은 모의 객체 테스트로 검증했습니다. 실제 배포 후 1회 [연결 테스트]·로그인·출근 1건을 확인해 주세요.
