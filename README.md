# Khartllan · 카르틀란

[www.khartllan.com](https://www.khartllan.com/) — 개인 세계관과 인공어 기록.
Astro로 생성하는 정적 사이트이며 GitHub Pages로 배포합니다.

## 개발과 검증

Node.js 24를 사용합니다 (`.node-version`).

```sh
npm ci
npm run dev
```

PR 전에는 다음을 실행합니다.

```sh
npm run check
npm run build
npx playwright install chromium
npm test
```

새 Linux 환경에서는 `npx playwright install --with-deps chromium`이 필요할 수
있습니다. `npm run preview`는 빌드한 `dist/`를 보여줍니다.

## 글과 구조

- `content/`: 기존 한국어 Markdown 원문. YAML의 `title`은 문서 제목,
  `order`는 같은 폴더 안의 순서입니다. 새 폴더 첫 문서는 `index.md`로 만듭니다.
  `draft: true`와 `private`, `templates`, `.obsidian` 폴더는 공개하지 않습니다.
- `src/lib/documents.ts`: 문서 경로, 탐색 순서, 요약과 검색 텍스트를 구성합니다.
- `src/components/`: 첫 화면, 본문, 문서 트리. 상위 경로, 목차, 이전·다음
  문서와 하위 문서 목록을 제공합니다.
- `src/pages/search.astro`: 제목과 본문을 브라우저 안에서 검색합니다.
  JavaScript 없이도 전체 문서 목록과 모든 본문을 읽을 수 있습니다.
- `src/styles/global.css`: 흰 배경, 반응형 레이아웃과 자체 호스팅 Noto Sans/KR.
  폰트 라이선스는 `public/fonts/licenses/`에 있습니다.
- `public/CNAME`: 기존 도메인 `www.khartllan.com`. DNS나 Pages 환경은 유지합니다.
- `scripts/legacy-paths.mjs`: 기존 Quartz의 `.html` 문서 주소도 빌드합니다.

새 글은 `content/`에 추가하면 목록·탐색·검색·사이트맵·RSS에 자동 반영됩니다.
새 폴더에는 `index.md`를 함께 추가합니다. 원문의 각주와 발음 기호를 보존하며,
단어장은 자체 어휘 자료에서 생성합니다. 서버나 Drive 인증은 없습니다.

## 배포와 이전

모든 변경은 `main` 대상 PR에서 검사합니다. PR은 배포하지 않으며, 병합하면
기존 GitHub Pages 워크플로가 `dist/`를 `github-pages` 환경에 배포합니다.

Quartz에서 옮긴 뒤 고대 라르다라쓰어의 네 문서를 새 교재로 개정했습니다. 한글 경로,
공백을 하이픈으로 바꾼 주소, 폴더 끝의 `/`, 본문 제목·각주 앵커를 유지합니다.
Astro의 디렉터리 주소와 기존 `.html` 주소도 함께 열립니다. 사이트맵은
`/sitemap.xml`, RSS는 기존과 같은 `/index.xml`에 있습니다.

Quartz 구현(`quartz/`, `quartz.config.ts`, `quartz.layout.ts`), 기존 `docs/`와
상위 프로젝트 전용 워크플로는 참고·복구용으로 그대로 보관합니다. Astro의
빌드·타입 검사·공개 페이지에는 포함되지 않습니다. 실제 사이트 코드는
`src/`, 활성 배포는 `.github/workflows/deploy.yml`을 사용합니다.
원문을 임의로 번역하거나 새 설정을 추가하지 않습니다. 외부 폰트, 분석 스크립트,
검색 서비스 없이 정적으로 작동합니다. 저장소별 작업 규칙은 `AGENTS.md`를
따릅니다.

## 정사 공개판

[정사](https://www.khartllan.com/canon/)의 현재 원고는 `content/canon/index.md`입니다.
[판본 목록과 저작권](https://www.khartllan.com/editions/)에서 각 공개판의 고유 주소를 찾을 수 있습니다.
[창작물 이용 안내](CONTENT-RIGHTS.md)는 기존 소프트웨어 고지와 함께 유지합니다.

다음 공개판을 만들 때는 직전 원고를 수정하기 전에 저장소 루트의 `editions/vX.Y.Z.md`로 복사합니다.
새 원고에는 `version`, `released`, `change`를 기록합니다.
이전 판은 고유 주소에 남고 현재 정사만 본문 검색과 읽기 순서에 들어갑니다.
저장소에는 공개가 결정된 원고만 넣습니다.

## 고대 라르다라쓰어 교재

- `content/인공어/고대 라르다라쓰어/`에 공개 원고만 둡니다. 소개, 발음 체계(준비학습), 명사(문법 3장), 단어장 주소는 유지합니다.
- `첫걸음/`의 장면과 문제는 각 과의 YAML 머리말에, 화용 해설은 본문에 있습니다. 발화 번호는 링크로 쓰이므로 유지합니다. 낱말 풀이의 순서와 수는 대사의 띄어쓰기 단위와 같습니다.
- `vocabulary.json`에는 표제어, 뜻과 관련 어형을 담습니다. 새 어형은 해당 표제어에 한 번만 등록합니다. 단어장에서 인용하는 문장과 과별 어휘 목록은 회화에서 자동으로 모읍니다.
- `문법/`과 `명사.md`가 문법서의 열두 장입니다. 유형별 표가 바뀌면 `문법 요약.md`의 해당 표도 함께 확인합니다.
- `script.json`은 고대 문자 2.0의 자모 순서, 표지와 교재 어형의 판독을 담습니다. `readings`에 `"nod": "nu[1,향]"`처럼 등록한 형태는 문법 표지를 쓰고, 그 밖에는 소리로 옮깁니다. 자모 순서와 전용 글꼴 `public/fonts/Lardarath-Regular.ttf`의 사용자 영역 부호를 함께 유지하세요.
- 대화와 어휘는 원고에서, 문법 예시는 본문의 인라인 코드와 표에서 빌드할 때 조판합니다. IPA와 독립된 어미 표기는 원래대로 둡니다. 새 예문에는 백틱을 붙이고, 관련 어형과 활용 분석은 각 JSON에서 확인하세요.
- `npm run build` 후 `npx playwright install chromium`과 `npm run books`를 실행하면 `dist/lardarath/`에 기존 네 권과 48쪽 고대 문자 대화집(`parallel.pdf`)이 생깁니다. `npm test`를 실행할 때도 테스트 전 단계에서 인쇄본을 생성하므로 Pages 배포에 포함됩니다. 개발 중 PDF는 `npm run preview`에서 확인합니다.
