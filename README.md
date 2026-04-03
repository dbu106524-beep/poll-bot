# 📊 Discord 자동 투표 봇

매일 **오전 8시 (KST)** 에 자동으로 투표를 올려주는 디스코드 봇입니다.

---

## ✨ 기능

| 커맨드 | 설명 |
|--------|------|
| `/addpoll` | 새 투표 예약 추가 (관리자 전용) |
| `/listpolls` | 예약된 투표 목록 확인 (관리자 전용) |
| `/deletepoll` | 예약 투표 삭제 (관리자 전용) |
| `/sendnow` | 예약된 투표 즉시 전송 (관리자 전용) |

---

## 🚀 설치 방법

### 1. 사전 준비
- [Node.js 18+](https://nodejs.org/) 설치

### 2. 파일 설치
```bash
cd discord-poll-bot
npm install
```

### 3. 봇 토큰 설정
```bash
cp .env.example .env
```
`.env` 파일을 열어 `DISCORD_TOKEN` 에 봇 토큰을 입력합니다.

### 4. Discord Developer Portal 설정
1. https://discord.com/developers/applications 접속
2. **New Application** 으로 앱 생성
3. **Bot** 탭 → **Add Bot** → 토큰 복사 → `.env`에 붙여넣기
4. **Bot** 탭 → **Privileged Gateway Intents** 에서 아래 항목 활성화:
   - ✅ `MESSAGE CONTENT INTENT`
   - ✅ `SERVER MEMBERS INTENT`
5. **OAuth2 → URL Generator** 에서 권한 설정:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Send Messages`, `Add Reactions`, `Embed Links`
6. 생성된 URL로 서버에 봇 초대

### 5. 봇 실행
```bash
npm start
```

---

## 📖 사용 예시

### 투표 추가
```
/addpoll
  question: 오늘 점심 뭐 먹을까요?
  options: 짜장면,짬뽕,탕수육,볶음밥
  channel: #general
```

### 투표 목록 확인
```
/listpolls
```

### 투표 삭제
```
/deletepoll id:3
```

---

## 🔄 24시간 운영 (서버 배포)

### PM2 사용 (권장)
```bash
npm install -g pm2
pm2 start index.js --name poll-bot
pm2 save
pm2 startup
```

### Railway / Render 같은 클라우드 서비스에도 배포 가능합니다.

---

## 📁 파일 구조
```
discord-poll-bot/
├── index.js      # 메인 봇 파일
├── database.js   # SQLite DB 모듈
├── polls.db      # 투표 데이터 저장 (자동 생성)
├── .env          # 환경변수 (토큰)
└── package.json
```
