// 카테고리와 자동 분류 단어. 색은 style.css의 .cat-* 에 있다.
// 위에서부터 차례로 확인하므로 순서가 곧 우선순위다. (예: "회의 자료 제출" → 서류·마감)
const CATEGORIES = [
  { id: 'deadline', name: '서류·마감', words: ['제출', '마감', '서류', '신청', '까지', '납부', '접수', '결제', '대금'] },
  { id: 'anniversary', name: '기념일', words: ['생일', '결혼식', '기념일', '돌잔치', '제사'] },
  { id: 'health', name: '건강', words: ['병원', '치과', '운동', '검진', '헬스', '진료', '약국', '내과', '외과', '피부과', '안과', '이비인후과', '필라테스', '요가'] },
  { id: 'study', name: '공부', words: ['시험', '강의', '수업', '과제', '공부', '스터디', '학원'] },
  { id: 'work', name: '업무', words: ['회의', '발표', '미팅', '출장', '보고서', '업무', '면접', '출근', '근무', '워크숍'] },
  { id: 'meet', name: '약속', words: ['약속', '저녁', '점심', '모임', '만나', '카페', '식사', '영화', '회식', '여행', '술자리'] },
  { id: 'etc', name: '개인·기타', words: [] },
];

function categoryOf(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
}

function guessCategory(text) {
  const hit = CATEGORIES.find((c) => c.words.some((w) => text.includes(w)));
  return hit ? hit.id : 'etc';
}
