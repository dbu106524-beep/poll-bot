# 📊 Discord 자동 투표 봇

> 매일 **오전 8시 (KST)** 에 자동으로 투표를 올려주는 디스코드 봇
> 요일별 설정, 실시간 투표, 관리자 로그까지 지원합니다.

---

## ✨ 주요 기능

- ⏰ **매일 오전 8시 자동 투표 전송** (요일별 설정 가능)
- 📅 **요일 커스텀** — 평일만, 주말만, 월·수·금만 등 자유롭게 설정
- ⚡ **실시간 투표** — 즉시 투표를 올리거나 진행 중인 투표에 항목 추가
- 👤 **서버 닉네임 표시** — 투표 참여자가 서버 닉네임으로 표시됨
- 🔁 **중복 투표 허용** — 여러 항목에 동시 투표 가능
- 📋 **관리자 로그 채널** — 누가 몇 시에 투표하고 취소했는지 기록
- 🏠 **서버별 독립 관리** — 각 서버마다 독립적인 투표 목록

---

## 📋 커맨드 목록

### 📌 예약 투표 (매일 오전 8시 자동 전송)

#### `/addpoll`
매일 오전 8시에 자동으로 올라오는 투표를 예약합니다.

| 옵션 | 필수 | 설명 |
|------|------|------|
| `question` | ✅ | 투표 질문 |
| `options` | ✅ | 투표 항목 (쉼표로 구분, 최대 10개) |
| `days` | ❌ | 전송 요일 (기본: 매일) |
| `channel` | ❌ | 전송할 채널 (기본: 현재 채널) |

**요일 입력 예시:**
```
매일        → 매일 전송
평일        → 월~금
주말        → 토, 일
월,수,금    → 월요일, 수요일, 금요일
화,목       → 화요일, 목요일
금,토       → 금요일, 토요일
월,화,수,목,일 → 원하는 요일 조합
```

**사용 예시:**
```
/addpoll question:오늘 점심 뭐 먹을까요? options:치킨,피자,삼겹살,족발 days:평일 channel:#투표
/addpoll question:이번 주 어땠나요? options:좋았다,보통,힘들었다 days:금
/addpoll question:주말 모임 장소? options:강남,홍대,잠실 days:금,토
```

---

#### `/listpolls`
이 서버에 예약된 투표 목록을 확인합니다.

```
/listpolls
```

출력 예시:
```
[ID: 1] 오늘 점심 뭐 먹을까요?
채널: #투표
요일: 평일
항목: 치킨, 피자, 삼겹살
```

---

#### `/deletepoll`
예약된 투표를 삭제합니다.

```
/deletepoll id:1
```

---

#### `/sendnow`
오늘 예약된 투표를 지금 즉시 전송합니다. (테스트용)

```
/sendnow
```

---

### ⚡ 실시간 투표

#### `/addlivepoll new` — 즉시 새 투표 올리기
예약 없이 지금 바로 투표를 올립니다.

```
/addlivepoll new question:저녁 뭐 먹을까요? options:치킨,피자,파스타 channel:#투표
```

---

#### `/addlivepoll addoption` — 진행 중인 투표에 항목 추가
이미 올라온 투표 메시지에 새 항목을 추가합니다.

**방법:**
1. 추가하고 싶은 투표 메시지에서 **우클릭 → ID 복사**
2. 아래 커맨드 실행:

```
/addlivepoll addoption messageid:1234567890 option:족발
```

새 이모지와 항목이 임베드에 자동으로 추가됩니다.

---

### 🔧 관리자 설정

#### `/setlogchannel` — 투표 로그 채널 설정
투표 참여/취소 기록을 받을 관리자 채널을 설정합니다.

```
/setlogchannel channel:#관리자로그
```

설정 후 로그 채널에 이런 메시지가 자동으로 기록됩니다:

```
✅ 투표 참여
투표: 오늘 점심 뭐 먹을까요?
항목: 1️⃣ 치킨
참여자: 홍길동 (@홍길동)
시각: 2026. 04. 04. 08:32:15

❌ 투표 취소
투표: 오늘 점심 뭐 먹을까요?
항목: 1️⃣ 치킨
취소한 사람: 홍길동 (@홍길동)
시각: 2026. 04. 04. 09:10:03
```

---

## 🚀 설치 방법

### 1. 사전 준비
- [Node.js 18+](https://nodejs.org/) 설치

### 2. 패키지 설치
```bash
npm install
```

### 3. 환경변수 설정
`.env.example` 을 복사해서 `.env` 파일 만들기:
```
DISCORD_TOKEN=여기에_디스코드_봇_토큰
```

### 4. Discord Developer Portal 설정
1. [discord.com/developers/applications](https://discord.com/developers/applications) 접속
2. **Bot** 탭 → 토큰 복사 → `.env`에 붙여넣기
3. **Privileged Gateway Intents** 에서 아래 항목 활성화:
   - ✅ `SERVER MEMBERS INTENT`
   - ✅ `MESSAGE CONTENT INTENT`
4. **OAuth2 → URL Generator** 에서 권한 설정:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Send Messages`, `Add Reactions`, `Embed Links`, `Manage Nicknames`
5. 생성된 URL로 서버에 봇 초대

### 5. 봇 실행
```bash
node index.js
```

---

## ☁️ Railway 배포 (24시간 운영)

1. [railway.app](https://railway.app) 접속 → GitHub 로그인
2. **New Project** → **GitHub Repository** → 이 레포 선택
3. **Variables** 탭에서 환경변수 추가:
   - `DISCORD_TOKEN` = 디스코드 봇 토큰
4. **Deploy** → 배포 완료!

---

## 📁 파일 구조

```
discord-poll-bot/
├── index.js          # 메인 봇 파일
├── database.js       # 데이터 저장 모듈
├── polls.json        # 예약 투표 데이터 (자동 생성)
├── active_polls.json # 진행 중인 투표 데이터 (자동 생성)
├── guild_config.json # 서버별 설정 (자동 생성)
├── .env              # 환경변수 (토큰)
└── package.json
```

---

## ⚠️ 주의사항

- 봇 역할이 유저 역할보다 **위에** 있어야 닉네임 변경 가능
- 서버 관리자는 봇이 닉네임 변경 **불가** (Discord 정책)
- Railway 배포 시 재시작되면 `active_polls.json` 초기화될 수 있음
  (예약 투표 `polls.json` 은 영향 없음)
