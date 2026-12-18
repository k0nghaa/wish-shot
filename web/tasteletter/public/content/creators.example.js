// 가짜 데이터로 채운 예시입니다. 실제 콘텐츠는 같은 모양으로 creators.js에 두고, creators.js는 커밋하지 않습니다.
// 처음 실행할 때: cp creators.example.js creators.js
// - id는 이벤트 creator 값입니다. 한 번 쓴 id는 다시 쓰지 않고, 실험 중에는 크리에이터를 빼거나 더하지 않습니다.
// - 크리에이터마다 위시 10개. image는 public 기준 경로, price는 원 단위 숫자(쉼표 없이)입니다.
// - reason, title의 \n은 줄바꿈이 됩니다.
window.TL_CREATORS = [
  {
    id: 1,
    title: '자취 5년차 ○○가\n아직 못 산 10가지',
    wishes: [
      { image: 'images/example/wish-01.png', reason: '세 번 장바구니에 넣었다 뺀 조명', name: '거실 무드등', price: 89000 },
      { image: 'images/example/wish-02.png', reason: '이사하면 깔려고 미뤄 둔 러그', name: '원형 러그', price: 64000 },
      { image: 'images/example/wish-03.png', reason: '무거울까 봐 1년째 고민한 냄비', name: '주물 냄비', price: 129000 },
      { image: 'images/example/wish-04.png', reason: '친구 집에서 보고 캡처한 시계', name: '우드 벽시계', price: 45000 },
      { image: 'images/example/wish-05.png', reason: '침대 옆에 딱 맞는 높이의 스툴', name: '원목 스툴', price: 85000 },
      { image: 'images/example/wish-06.png', reason: '아침을 먹게 될 것 같은 토스터', name: '레트로 토스터', price: 98000 },
      { image: 'images/example/wish-07.png', reason: '꽃 한 송이만 꽂아도 예쁜 화병', name: '유리 화병', price: 32000 },
      { image: 'images/example/wish-08.png', reason: '작업할 때 틀어 두고 싶은 스피커', name: '블루투스 스피커', price: 159000 },
      { image: 'images/example/wish-09.png', reason: '손에 착 감기는 두꺼운 머그', name: '도자기 머그', price: 18000 },
      { image: 'images/example/wish-10.png', reason: '둘 곳이 없어서 못 산 거울', name: '아치 전신거울', price: 119000 },
    ],
  },
  {
    id: 2,
    title: '신혼집 꾸미는 △△의\n장바구니 10가지',
    wishes: [
      { image: 'images/example/wish-06.png', reason: '아침을 먹게 될 것 같은 토스터', name: '레트로 토스터', price: 98000 },
      { image: 'images/example/wish-07.png', reason: '꽃 한 송이만 꽂아도 예쁜 화병', name: '유리 화병', price: 32000 },
      { image: 'images/example/wish-08.png', reason: '작업할 때 틀어 두고 싶은 스피커', name: '블루투스 스피커', price: 159000 },
      { image: 'images/example/wish-09.png', reason: '손에 착 감기는 두꺼운 머그', name: '도자기 머그', price: 18000 },
      { image: 'images/example/wish-10.png', reason: '둘 곳이 없어서 못 산 거울', name: '아치 전신거울', price: 119000 },
      { image: 'images/example/wish-01.png', reason: '세 번 장바구니에 넣었다 뺀 조명', name: '거실 무드등', price: 89000 },
      { image: 'images/example/wish-02.png', reason: '이사하면 깔려고 미뤄 둔 러그', name: '원형 러그', price: 64000 },
      { image: 'images/example/wish-03.png', reason: '무거울까 봐 1년째 고민한 냄비', name: '주물 냄비', price: 129000 },
      { image: 'images/example/wish-04.png', reason: '친구 집에서 보고 캡처한 시계', name: '우드 벽시계', price: 45000 },
      { image: 'images/example/wish-05.png', reason: '침대 옆에 딱 맞는 높이의 스툴', name: '원목 스툴', price: 85000 },
    ],
  },
];
