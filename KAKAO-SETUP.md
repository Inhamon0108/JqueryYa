# JqueryYa 카카오 로그인 설정

## 새 환경에서 실행하기

1. Node.js 20.19 이상과 MySQL을 준비한다. 기존 PC는 MySQL 8.4.13을 127.0.0.1 포트 3306에서 실행했다. 새 PC에서는 빈 DB와 해당 DB에 테이블을 만들고 수정할 수 있는 계정을 준비한다. DB 데이터와 계정은 ZIP에 포함되지 않는다.
2. 프로젝트 루트의 PowerShell에서 아래 명령을 실행한다. 기존 .env는 유지한다.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

3. 마지막 명령의 결과를 로컬 .env의 COOKIE_SECRET에 넣는다. DB_USER, DB_NAME, DB_PASSWORD는 실제 MySQL 계정과 DB에 맞춘다. 비밀번호와 키는 채팅이나 Git에 올리지 않는다.
4. [카카오 개발자 콘솔](https://developers.kakao.com/console/app)에서 해당 앱의 카카오 로그인 사용 설정을 ON으로 둔다. 앱 → 플랫폼 키 → REST API 키에서 같은 키에 아래 주소를 카카오 로그인 리다이렉트 URI로 등록하고 저장한다.

```text
http://localhost:3200/api/auth/kakao/callback
```

5. .env의 KAKAO_REST_API_KEY에는 REST API 키를, KAKAO_CLIENT_SECRET에는 해당 키의 **카카오 로그인** 행에 있는 활성화된 코드를 넣는다. 비즈니스 인증용 코드는 별도다. KAKAO_REDIRECT_URI는 위 주소와 정확히 일치시킨다. 화면에 공개된 시크릿은 재발급 후 해당 키를 사용하는 서버에도 갱신한다.
6. npm start로 실행한다. .env 변경 후에는 기존 서버를 종료하고 다시 실행한다. http://localhost:3200 에서 새로 로그인을 시작한다. 브라우저에서 localhost와 127.0.0.1을 섞으면 세션이 달라진다.
7. 동의 후 같은 브라우저에서 http://localhost:3200/api/auth/me 를 열어 HTTP 200과 ok 값이 true인지 확인한다. 302 리다이렉트만으로는 토큰 교환 성공을 확인할 수 없다.

## 실패할 때

- SequelizeConnectionRefusedError가 뜨면 MySQL 프로세스와 포트부터 확인한다.
- login=config는 REST API 키가 비어 있을 때 발생한다. KOE006은 등록한 콜백 주소와 요청 주소를 비교한다.
- login=failed는 여러 오류를 한 화면에 표시한다. 계속 실패하면 src/routes/auth.js의 콜백 오류 처리에서 오류 이름과 카카오 오류 코드만 확인한다. 인가 코드, 토큰, 시크릿, 전체 요청 URL은 기록하지 않는다.
