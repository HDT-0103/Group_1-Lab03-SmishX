import { Link } from 'react-router'
import { Container, SectionHeading } from '../components/ui/Primitives'

export function NotFound() {
  return <Container className="section-space"><SectionHeading title="Không tìm thấy trang" description="Đường dẫn này không tồn tại. Kiểm tra lại địa chỉ hoặc quay về trang chủ." /><Link className="button secondary mt-6" to="/">Về Home</Link></Container>
}
