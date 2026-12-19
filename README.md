# computer-use-freefall

[Freefall](https://github.com/walidboulanouar/freefall)의 핵심 설계를 **터미널 텍스트 CLI**로 단순화한 macOS 에이전트입니다.
구조와 모델은 형제 프로젝트 `computer-use-opensky`와 같습니다(Amazon Bedrock, `us.openai.gpt-6.1-terra`, AWS 자격증명 체인).

## opensky와 무엇이 다른가

| | computer-use-opensky | computer-use-freefall |
|---|---|---|
| 모델 계약 | 단일 `desktop` tool, JSON steps | **한 줄에 명령 하나**(텍스트) |
| 실행 시점 | 응답이 끝난 뒤 배치 실행 | **`ConverseStream`**: 한 줄이 완성되는 즉시 실행 |
| 좌표 | 0–1000 정규화 | 스크린샷 픽셀(내부에서 화면 좌표로 변환) |
| UI 대상 | 클릭 지점 컨트롤만 식별 | 앞 앱 접근성 요소를 **`#N`** 으로 나열 → `press #N`, `type #N "…"` |
| 모델 없이 처리 | 없음 | **즉시 명령**: `scroll down`, `next tab`, `zoom in`, `open Safari` … |
| 위험 신고 | 모델이 `effect` 신고 | 컨트롤 이름 규칙 + 키(`enter`=send). 종료·닫기는 항상 확인 |
| 기본 승인 | `auto`(안 물음) | `auto`(안 물음) |

Freefall의 음성, Swift 앱, 멀티 모델, Background 모드, MCP, Live 모드는 의도적으로 제외했습니다.

## 빠른 시작
```bash
npm install
npm run doctor                      # 권한, #N 열거, Bedrock 호출 점검
node bin/computer-use.js   # 대화형
node bin/computer-use.js --ask all "메모 앱을 열고 '회의 3시'라고 적어줘"
```
macOS 14+, Node ≥ 24, 터미널에 **손쉬운 사용**과 **화면 기록** 권한이 필요합니다. 스크린샷은 Bedrock으로 전송됩니다.

## 명령 문법 (모델이 쓰는 것)
```
open "Safari" | open "https://example.com"
press #N | press cmd+l | press enter
type "text" | type #N "text"        focus #N
click X Y [left|right|middle] [x2]   double X Y   move X Y
drag X1 Y1 X2 Y2                     scroll [X Y] DX DY    wait MS
note "…"                             done "짧은 답"
```
요소 목록은 매 턴 `#N Button "Send" @x,y` 형태로 모델에게 전달됩니다. 화면이 바뀌면 번호는 낡은 것으로 표시되어, 새 목록을 받기 전에는 `#N` 명령이 건너뛰어집니다.

## 안전
- 모델은 제안만 하고 승인은 터미널에서 사람이 `y`를 입력해야 합니다.
- 모드: `auto`(기본: 묻지 않음) / `all`(모든 클릭·입력) / `matters`(결제·삭제·전송·동의·자격증명) / `never`(필수 항목만). `auto`를 제외한 모드에서는 `cmd+q`, `cmd+w`를 항상 확인합니다. 검증, 개입 감지, 재시도 금지는 `auto`에서도 적용됩니다.
- `#N`은 실행 직전에 역할·이름을 다시 확인하고, 달라졌으면 실행하지 않습니다.
- 비밀번호 필드에는 입력하지 않고, 필드 값은 읽지 않습니다.
- 변화 없는 명령은 반복하지 않고, 사용자가 키보드나 마우스를 쓰면 `Paused`로 멈춥니다. Ctrl+C로 중단합니다.
- AXPress가 불확실하면 마우스 클릭으로 재시도하지 않습니다(이중 클릭 방지).

## 환경변수
`CU_MODEL_ID`, `CU_AWS_REGION`, `AWS_PROFILE`, `CU_ASK`, `CU_TIMING=1`, `CU_STRICT_POINTER=1`

## 검증 상태
- ✅ 단위 테스트 5개(문법 파서, 즉시 명령, 승인 모드, 재시도·비밀번호·터미널 보호)
- ✅ `--doctor`: 권한, Bedrock 호출 성공. Finder를 대상으로 `#N` 열거 확인
- ⚠️ **실제 입력 경로(클릭, 타이핑, 드래그, 스트리밍 실행)는 아직 실행해 보지 않았습니다.** 마우스에서 손을 뗀 상태로 먼저 `--ask all`로 시험하세요.
- ⚠️ `ConverseStream`이 이 모델에서 되는지 미확인(안 되면 일반 Converse로 폴백).
