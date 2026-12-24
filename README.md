# QuickESCReact

🎯 **Enter–Escape 반응 속도 테스트 웹앱**  
사용자의 반사 신경을 측정하는 간단한 웹 기반 테스트 도구입니다.  
**Enter** 키로 시작하고, 화면 색상이 바뀌면 **Escape** 키를 눌러 반응 시간을 측정하세요.
휴대폰과 태블릿에서는 화면을 터치해 시작하고, 귀신이 나오면 아무 데나 터치하세요.

👉 [바로가기](https://escordie.gomiping.com)

---

## 📦 프로젝트 구조

- `index.html`: 메인 HTML 및 CSS, JS 포함
- Pure HTML/CSS/JavaScript만 사용 (외부 의존성 없음)
- 반응 시간 기록 및 평균 계산 기능 포함

---

## 🚀 실행 방법

### 방법 1: 브라우저에서 직접 열기
```bash
# 파일 탐색기에서 index.html을 더블클릭하거나
open index.html  # macOS
start index.html # Windows
```

### 방법 2: Python 로컬 서버
```bash
# Python 3
python -m http.server 8000

# Python 2
python -m SimpleHTTPServer 8000

# 브라우저에서 http://localhost:8000 접속
```

### 방법 3: Node.js 로컬 서버
```bash
# npx 사용 (설치 불필요)
npx serve

# 또는 http-server 설치 후 사용
npm install -g http-server
http-server

# 브라우저에서 http://localhost:8080 접속
```

### 방법 4: VS Code Live Server
1. VS Code에서 "Live Server" 확장 프로그램 설치
2. `index.html` 우클릭 → "Open with Live Server"

> **Note**: 배경 음악(`resource/audio/bg.mp3`)이 자동 재생되려면 로컬 서버를 통해 실행하는 것을 권장합니다.

---

## ⚙️ 사용법

1. 페이지를 열고 **Enter** 키를 누르세요. (터치 기기: 화면 터치)
2. 화면에 공포 이미지가 나타나면 **즉시 Escape** 키를 누르세요. (터치 기기: 화면 터치)
3. 반응 시간이 기록되고, 여러 번 시도하면 평균 반응 속도도 확인할 수 있습니다.
4. 다시 시도하려면 "다시 시작" 버튼을 클릭하세요.

---

## 📊 주요 기능

- 무작위 시간 딜레이 후 공포 이미지 표시
- 배경 음악 자동 재생
- 반응 시간(ms) 측정
- 반응 기록 리스트 및 평균 시간 계산
- 너무 일찍 Escape를 누른 경우 경고

---

## 📄 라이선스

MIT License
